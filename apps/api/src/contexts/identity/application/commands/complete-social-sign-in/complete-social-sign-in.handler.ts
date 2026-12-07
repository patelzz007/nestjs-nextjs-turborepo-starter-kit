import { Inject, Logger } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { CanonicalEmailSchema, type EpochMs } from "@workspace/shared";

import { CLOCK, type Clock } from "@kit/core";
import { mayLinkByEmail, SocialIdentity, type SocialProfile } from "@kit/social-sign-in";
import { USER_GRANTS_READ, type UserGrantsReadPort } from "../../../../../platform/application/ports/authorization.port";
import type { UnitOfWork } from "../../../../../platform/application/unit-of-work.port";
import type { UserAccount } from "../../../domain/aggregates/user-account.aggregate";
import { SocialIdentityNotLinkedError, SocialSignInInvalidError } from "../../../domain/errors/identity.errors";
import { EmailAddress } from "../../../domain/value-objects/email-address.value-object";
import type { IdentityScope } from "../../identity-scope";
import type { AuthFlowSubjectPort } from "../../ports/auth-flow.port";
import type { IdGeneratorPort } from "../../ports/id-generator.port";
import { AUTH_FLOW_SUBJECT, ID_GENERATOR, IDENTITY_UNIT_OF_WORK, SOCIAL_COMPLETE_OPERATION } from "../../ports/identity.tokens";
import { assertAdminPanelSignIn } from "../../services/admin-panel-sign-in";
import { LoginVerificationGate } from "../../services/login-verification.gate";
import { SecondFactorChallenge } from "../../services/second-factor-challenge";
import { SocialAttemptConsumption } from "../../services/social-attempt-consumption";
import { SOCIAL_PROVIDER_NAMES } from "../../services/social-provider-names";
import { CompleteSocialSignInCommand, type SocialSignInResult } from "./complete-social-sign-in.command";

/** Who a completed social sign-in is, or why it stops. */
type SignInOutcome = { readonly kind: "account"; readonly account: UserAccount } | { readonly kind: "not-linked" } | { readonly kind: "refused" };

/**
 * A social sign-in: the provider's verified answer is the first factor, standing in for the password. The attempt is
 * consumed (once, only by the page that started it) before the provider is asked; then the provider account is found
 * by `(provider, subject)` — or, the first time, linked automatically to the account with the same email when both
 * sides verified it (decision A2) — and the account must be allowed to sign in. After it, everything is as after a
 * password: the admin panel's gate, the second factor when the account has one (the challenge remembers the first
 * factor was social), then login verification. A provider account linked to nobody is told how to link it.
 */
@CommandHandler(CompleteSocialSignInCommand)
export class CompleteSocialSignInHandler implements ICommandHandler<CompleteSocialSignInCommand, SocialSignInResult> {
	private readonly logger: Logger = new Logger(CompleteSocialSignInHandler.name);

	public constructor(
		@Inject(IDENTITY_UNIT_OF_WORK) private readonly uow: UnitOfWork<IdentityScope>,
		@Inject(ID_GENERATOR) private readonly ids: IdGeneratorPort,
		@Inject(USER_GRANTS_READ) private readonly grants: UserGrantsReadPort,
		@Inject(AUTH_FLOW_SUBJECT) private readonly flowSubject: AuthFlowSubjectPort,
		@Inject(CLOCK) private readonly clock: Clock,
		private readonly consumption: SocialAttemptConsumption,
		private readonly verification: LoginVerificationGate,
		private readonly secondFactor: SecondFactorChallenge,
	) {}

	public async execute(command: CompleteSocialSignInCommand): Promise<SocialSignInResult> {
		const { actor, input } = command;
		const now: EpochMs = this.clock.now();
		const { attempt, profile } = await this.consumption.consume(actor, input.proof, "SIGN_IN", null, now);
		const outcome: SignInOutcome = await this.uow.runSystemOperation(SOCIAL_COMPLETE_OPERATION, actor, (scope: IdentityScope) => this.accountFor(scope, profile, now));
		if (outcome.kind === "not-linked") {
			this.logger.warn({ event: "social.sign_in.not_linked", provider: attempt.provider });
			throw new SocialIdentityNotLinkedError(SOCIAL_PROVIDER_NAMES[attempt.provider]);
		}
		if (outcome.kind === "refused") {
			this.logger.warn({ event: "social.sign_in.rejected", provider: attempt.provider });
			throw new SocialSignInInvalidError();
		}
		const { account } = outcome;
		this.flowSubject.identify(account.id);
		await assertAdminPanelSignIn(input.clientType, account, this.grants);
		if (account.twoFactorEnabled) {
			return this.secondFactor.open(actor, account, { clientType: input.clientType ?? null, device: input.device, firstFactor: "SOCIAL" }, now);
		}
		return this.verification.continueLogin(actor, {
			userId: account.id,
			clientType: input.clientType ?? null,
			deviceInfo: input.device.userAgent,
			ipAddress: input.device.ipAddress,
			signInMethod: "SOCIAL",
			device: input.device,
			isLoadTestUser: account.isLoadTestUser,
		});
	}

	/** The account the verified profile signs in, linking it first when the linking rule allows. */
	private async accountFor(scope: IdentityScope, profile: SocialProfile, now: EpochMs): Promise<SignInOutcome> {
		const identity: SocialIdentity | null =
			(await scope.socialIdentities.findByProviderSubject(profile.provider, profile.subject)) ?? (await this.linkByEmail(scope, profile, now));
		if (identity === null) {
			return { kind: "not-linked" };
		}
		const account: UserAccount | null = await scope.accounts.findById(identity.userId);
		if (account === null || !account.canSignIn() || account.lockout.isLockedAt(now)) {
			return { kind: "refused" };
		}
		identity.recordSignIn(profile, now);
		await scope.socialIdentities.save(identity);
		if (!account.twoFactorEnabled) {
			// The sign-in is complete with this factor (as after a matching password): the failed-attempt count clears.
			await scope.accounts.resetLockout(account.id, now);
		}
		return { kind: "account", account };
	}

	/** A new link to the account with the profile's email, when both sides verified it (decision A2); `null` otherwise. */
	private async linkByEmail(scope: IdentityScope, profile: SocialProfile, now: EpochMs): Promise<SocialIdentity | null> {
		const email = profile.email === null ? null : CanonicalEmailSchema.safeParse(profile.email);
		if (email === null || !email.success) {
			return null;
		}
		const account: UserAccount | null = await scope.accounts.findByEmail(EmailAddress.of(email.data));
		const candidate = account === null ? null : { email: account.email.value, emailVerified: account.isEmailVerifiedAt(now) };
		if (account === null || !mayLinkByEmail(profile, candidate)) {
			return null;
		}
		const identity = SocialIdentity.link({ id: this.ids.next(), userId: account.id, profile }, now);
		if (await scope.socialIdentities.add(identity)) {
			this.logger.log({ event: "social.identity.linked_by_email", provider: profile.provider, userId: account.id });
			return identity;
		}
		// Another request linked the same provider account a moment ago: use that link.
		return scope.socialIdentities.findByProviderSubject(profile.provider, profile.subject);
	}
}
