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

/** Hashed for every login so an unknown email costs the same time as a wrong password (no account enumeration by timing). */
const TIMING_EQUALIZER_PASSWORD = "dummy-password-to-prevent-timing-attack";

type LoginResult = LoginServiceResponse | LoginRestrictedEnrollmentResponse | LoginTwoFactorPendingResponse | LoginVerificationPendingResponse;

@CommandHandler(LogInCommand)
export class LogInHandler implements ICommandHandler<LogInCommand, LoginResult> {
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

		const timingHash: string = await this.crypto.hash(TIMING_EQUALIZER_PASSWORD);
		const passwordMatches: boolean = await this.crypto.compare(input.body.password, account?.passwordHash ?? timingHash);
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
