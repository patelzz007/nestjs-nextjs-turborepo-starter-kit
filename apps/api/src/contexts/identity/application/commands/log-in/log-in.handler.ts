import { Inject } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import type { EpochMs, LoginRestrictedEnrollmentResponse, LoginServiceResponse, LoginTwoFactorPendingResponse, LoginVerificationPendingResponse } from "@workspace/shared";

import { CLOCK, type Clock } from "@kit/core";
import { USER_GRANTS_READ, type UserGrantsReadPort } from "../../../../../platform/application/ports/authorization.port";
import type { UnitOfWork } from "../../../../../platform/application/unit-of-work.port";
import type { PasswordSignInDecision, UserAccount } from "../../../domain/aggregates/user-account.aggregate";
import { InvalidCredentialsError } from "../../../domain/errors/identity.errors";
import { EmailAddress } from "../../../domain/value-objects/email-address.value-object";
import type { FailedSignInOutcome } from "../../../domain/value-objects/lockout-state.value-object";
import type { IdentityScope } from "../../identity-scope";
import type { AuthFlowSubjectPort } from "../../ports/auth-flow.port";
import type { CredentialCryptoPort } from "../../ports/credential-crypto.port";
import {
	AUTH_FLOW_SUBJECT,
	CREDENTIAL_CRYPTO,
	IDENTITY_UNIT_OF_WORK,
	ACCOUNT_LOOKUP_OPERATION,
	LOGIN_FAILURE_OPERATION,
	LOGIN_LOCKOUT_RESET_OPERATION,
} from "../../ports/identity.tokens";
import { assertAdminPanelSignIn } from "../../services/admin-panel-sign-in";
import { LoginVerificationGate } from "../../services/login-verification.gate";
import { SecondFactorChallenge } from "../../services/second-factor-challenge";
import { LogInCommand } from "./log-in.command";

/**
 * Compared against when the email is unknown, so an unknown email costs the same single bcrypt `compare` as a wrong
 * password (no account enumeration by timing). It is hashed once per process, not once per login: see
 * {@link LogInHandler.equalizerHash}.
 */
const TIMING_EQUALIZER_PASSWORD = "dummy-password-to-prevent-timing-attack";

type LoginResult = LoginServiceResponse | LoginRestrictedEnrollmentResponse | LoginTwoFactorPendingResponse | LoginVerificationPendingResponse;

@CommandHandler(LogInCommand)
export class LogInHandler implements ICommandHandler<LogInCommand, LoginResult> {
	/** The hash of {@link TIMING_EQUALIZER_PASSWORD}: started on the first login, then shared by every later one. */
	private timingHash: Promise<string> | null = null;

	public constructor(
		@Inject(IDENTITY_UNIT_OF_WORK) private readonly uow: UnitOfWork<IdentityScope>,
		@Inject(CREDENTIAL_CRYPTO) private readonly crypto: CredentialCryptoPort,
		@Inject(USER_GRANTS_READ) private readonly grants: UserGrantsReadPort,
		@Inject(AUTH_FLOW_SUBJECT) private readonly flowSubject: AuthFlowSubjectPort,
		@Inject(CLOCK) private readonly clock: Clock,
		private readonly verification: LoginVerificationGate,
		private readonly secondFactor: SecondFactorChallenge,
	) {}

	public async execute(command: LogInCommand): Promise<LoginResult> {
		const { actor, input } = command;
		const email: EmailAddress = EmailAddress.of(input.body.email);
		const account: UserAccount | null = await this.uow.runSystemOperation(ACCOUNT_LOOKUP_OPERATION, actor, (scope) => scope.accounts.findByEmail(email));
		if (account !== null) {
			this.flowSubject.identify(account.id);
		}

		const passwordMatches: boolean = await this.crypto.compare(input.body.password, account?.passwordHash ?? (await this.equalizerHash()));
		const now: EpochMs = this.clock.now();
		if (account === null) {
			throw new InvalidCredentialsError();
		}

		const decision: PasswordSignInDecision = account.evaluatePasswordSignIn(passwordMatches, now);
		if (decision === "locked") {
			throw new InvalidCredentialsError();
		}
		if (decision === "rejected") {
			await this.countFailedAttempt(command, account, now);
			throw new InvalidCredentialsError();
		}

		// Admin panel sign-in: uniform INVALID_CREDENTIALS for an account without dashboard access (no capability probing).
		await assertAdminPanelSignIn(input.clientType, account, this.grants);

		if (!account.twoFactorEnabled) {
			await this.uow.runSystemOperation(LOGIN_LOCKOUT_RESET_OPERATION, actor, (scope) => scope.accounts.resetLockout(account.id, now));
			return this.verification.continueLogin(actor, {
				userId: account.id,
				clientType: input.clientType ?? null,
				deviceInfo: input.device.userAgent,
				ipAddress: input.device.ipAddress,
				signInMethod: "PASSWORD",
				device: input.device,
				isLoadTestUser: account.isLoadTestUser,
			});
		}

		return this.secondFactor.open(actor, account, { clientType: input.clientType ?? null, device: input.device, firstFactor: "PASSWORD" }, now);
	}

	/**
	 * The stand-in hash an unknown email is compared against.
	 *
	 * What: hashes {@link TIMING_EQUALIZER_PASSWORD} on first need and keeps the promise, so concurrent first logins
	 * share one hash and every later login reuses it.
	 * Why: hashing it on every attempt doubled the bcrypt work of each login (audit finding F9) without adding any
	 * timing protection; the protection comes from the one `compare`, which still runs for known and unknown emails.
	 * Where: only {@link LogInHandler.execute}. The magic-link handler uses the same pattern for its code.
	 * Principle: single responsibility (one private method owns the memoised secret) and encapsulation (the cache is
	 * private state of this singleton handler).
	 *
	 * @returns The bcrypt hash of the equalizer password.
	 */
	private equalizerHash(): Promise<string> {
		this.timingHash ??= this.crypto.hash(TIMING_EQUALIZER_PASSWORD);
		return this.timingHash;
	}

	/** D19: one atomic statement counts the failure and takes the lock; the attempt that locked it sends the notice. */
	private async countFailedAttempt(command: LogInCommand, account: UserAccount, now: EpochMs): Promise<void> {
		await this.uow.runSystemOperation(LOGIN_FAILURE_OPERATION, command.actor, async (scope: IdentityScope): Promise<void> => {
			const outcome: FailedSignInOutcome | null = await scope.accounts.recordFailedSignIn(account.id, now);
			if (outcome?.lockedNow === true && outcome.state.lockedUntil !== null) {
				await scope.emails.sendAccountLockedEmail(account.email.value, outcome.state.lockedUntil);
			}
		});
	}
}
