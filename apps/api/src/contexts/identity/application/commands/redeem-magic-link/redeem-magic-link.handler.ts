import { Inject, Logger } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import type { EpochMs } from "@workspace/shared";

import { CLOCK, type Clock } from "@kit/core";
import type { MagicLink, MagicLinkIssuer } from "@kit/magic-link";
import { USER_GRANTS_READ, type UserGrantsReadPort } from "../../../../../platform/application/ports/authorization.port";
import type { UnitOfWork } from "../../../../../platform/application/unit-of-work.port";
import type { UserAccount } from "../../../domain/aggregates/user-account.aggregate";
import { MagicLinkInvalidError } from "../../../domain/errors/identity.errors";
import { EmailAddress } from "../../../domain/value-objects/email-address.value-object";
import type { IdentityScope } from "../../identity-scope";
import type { AuthFlowSubjectPort } from "../../ports/auth-flow.port";
import type { CredentialCryptoPort } from "../../ports/credential-crypto.port";
import { AUTH_FLOW_SUBJECT, CREDENTIAL_CRYPTO, IDENTITY_UNIT_OF_WORK, MAGIC_LINK_ISSUER, MAGIC_LINK_REDEEM_OPERATION } from "../../ports/identity.tokens";
import { assertAdminPanelSignIn } from "../../services/admin-panel-sign-in";
import { LoginVerificationGate } from "../../services/login-verification.gate";
import { SecondFactorChallenge } from "../../services/second-factor-challenge";
import { RedeemMagicLinkCommand, type MagicLinkProof, type MagicLinkSignInResult } from "./redeem-magic-link.command";

/** Compared when a typed code has no link to check against, so an email without an open link answers as slowly as one with. */
const TIMING_EQUALIZER_CODE = "000000";

/**
 * A magic-link sign-in: the link (or its code) proves the person reads the account's mailbox — the first factor,
 * standing in for the password. The link is consumed by compare-and-set, so of two requests presenting it only one
 * signs in; a wrong code counts against the link (five spend it). An unknown link, a used, expired or spent one, an
 * email without an open link, and a locked, inactive or deleted account all answer the same `MagicLinkInvalidError`.
 * After it, everything is as after a password: the admin panel's gate, the second factor when the account has one
 * (the challenge remembers the first factor was a magic link), then login verification.
 */
@CommandHandler(RedeemMagicLinkCommand)
export class RedeemMagicLinkHandler implements ICommandHandler<RedeemMagicLinkCommand, MagicLinkSignInResult> {
	private readonly logger: Logger = new Logger(RedeemMagicLinkHandler.name);
	/** A hash of {@link TIMING_EQUALIZER_CODE}, made once on first need. */
	private timingHash: Promise<string> | null = null;

	public constructor(
		@Inject(IDENTITY_UNIT_OF_WORK) private readonly uow: UnitOfWork<IdentityScope>,
		@Inject(MAGIC_LINK_ISSUER) private readonly issuer: MagicLinkIssuer,
		@Inject(CREDENTIAL_CRYPTO) private readonly crypto: CredentialCryptoPort,
		@Inject(USER_GRANTS_READ) private readonly grants: UserGrantsReadPort,
		@Inject(AUTH_FLOW_SUBJECT) private readonly flowSubject: AuthFlowSubjectPort,
		@Inject(CLOCK) private readonly clock: Clock,
		private readonly verification: LoginVerificationGate,
		private readonly secondFactor: SecondFactorChallenge,
	) {}

	public async execute(command: RedeemMagicLinkCommand): Promise<MagicLinkSignInResult> {
		const { actor, input } = command;
		const now: EpochMs = this.clock.now();
		const account: UserAccount | null = await this.uow.runSystemOperation(MAGIC_LINK_REDEEM_OPERATION, actor, async (scope: IdentityScope): Promise<UserAccount | null> => {
			const link: MagicLink | null = await this.acceptedLink(scope, input.proof, now);
			if (link === null || !link.tryConsume(now) || !(await scope.magicLinks.saveConsumed(link))) {
				return null;
			}
			const owner: UserAccount | null = await scope.accounts.findById(link.userId);
			if (owner === null || !owner.canSignIn() || owner.lockout.isLockedAt(now)) {
				return null;
			}
			if (!owner.twoFactorEnabled) {
				// The sign-in is complete with this factor (as after a matching password): the failed-attempt count clears.
				await scope.accounts.resetLockout(owner.id, now);
			}
			return owner;
		});
		if (account === null) {
			this.logger.warn({ event: "magic_link.sign_in.rejected", via: input.proof.via });
			throw new MagicLinkInvalidError();
		}
		this.flowSubject.identify(account.id);
		await assertAdminPanelSignIn(input.clientType, account, this.grants);
		if (account.twoFactorEnabled) {
			return this.secondFactor.open(actor, account, { clientType: input.clientType ?? null, device: input.device, firstFactor: "MAGIC_LINK" }, now);
		}
		return this.verification.continueLogin(actor, {
			userId: account.id,
			clientType: input.clientType ?? null,
			deviceInfo: input.device.userAgent,
			ipAddress: input.device.ipAddress,
			signInMethod: "MAGIC_LINK",
			device: input.device,
			isLoadTestUser: account.isLoadTestUser,
		});
	}

	/** The usable link the proof names, or `null`; a wrong code is counted against the account's open link. */
	private async acceptedLink(scope: IdentityScope, proof: MagicLinkProof, now: EpochMs): Promise<MagicLink | null> {
		if (proof.via === "token") {
			return scope.magicLinks.findUsableByDigest(this.issuer.digestOf(proof.token), now);
		}
		const owner: UserAccount | null = await scope.accounts.findByEmail(EmailAddress.of(proof.email));
		const link: MagicLink | null = owner === null ? null : await scope.magicLinks.findLatestUsableOf(owner.id, now);
		if (link === null) {
			await this.crypto.compare(proof.code, await this.equalizerHash());
			return null;
		}
		if (await this.issuer.codeMatches(link, proof.code)) {
			return link;
		}
		await scope.magicLinks.recordFailedCode(link.id, now);
		return null;
	}

	private equalizerHash(): Promise<string> {
		this.timingHash ??= this.crypto.hash(TIMING_EQUALIZER_CODE);
		return this.timingHash;
	}
}
