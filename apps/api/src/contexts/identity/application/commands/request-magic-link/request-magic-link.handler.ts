import { Inject } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import type { EpochMs, MagicLinkRequestResponse } from "@workspace/shared";

import { CLOCK, type Clock } from "@kit/core";
import type { MagicLinkIssuer, MagicLinkSecrets } from "@kit/magic-link";
import type { UnitOfWork } from "../../../../../platform/application/unit-of-work.port";
import type { UserAccount } from "../../../domain/aggregates/user-account.aggregate";
import { EmailAddress } from "../../../domain/value-objects/email-address.value-object";
import type { IdentityScope } from "../../identity-scope";
import type { AuthFlowSubjectPort } from "../../ports/auth-flow.port";
import type { IdGeneratorPort } from "../../ports/id-generator.port";
import { AUTH_FLOW_SUBJECT, ID_GENERATOR, IDENTITY_UNIT_OF_WORK, MAGIC_LINK_ISSUER, MAGIC_LINK_REQUEST_OPERATION } from "../../ports/identity.tokens";
import { RequestMagicLinkCommand } from "./request-magic-link.command";

/** The same answer whether or not the email has an account (no account enumeration). */
export const MAGIC_LINK_REQUEST_RESPONSE: MagicLinkRequestResponse = { message: "If an account with that email exists, a sign-in link has been sent." };

/** Milliseconds in a minute: the email states the link's lifetime in minutes. */
const MS_PER_MINUTE = 60_000;

/**
 * Emails a magic link to an account that may sign in. The secrets are made (and the code hashed) before the account is
 * looked up, so an unknown email takes as long as a known one; a deleted, inactive or banned account gets nothing, and
 * the answer is the same either way. A new link expires the account's older open ones in the same transaction that
 * stores it and requests the email (ADR 060: the email commits with the link).
 */
@CommandHandler(RequestMagicLinkCommand)
export class RequestMagicLinkHandler implements ICommandHandler<RequestMagicLinkCommand, MagicLinkRequestResponse> {
	public constructor(
		@Inject(IDENTITY_UNIT_OF_WORK) private readonly uow: UnitOfWork<IdentityScope>,
		@Inject(MAGIC_LINK_ISSUER) private readonly issuer: MagicLinkIssuer,
		@Inject(ID_GENERATOR) private readonly ids: IdGeneratorPort,
		@Inject(AUTH_FLOW_SUBJECT) private readonly flowSubject: AuthFlowSubjectPort,
		@Inject(CLOCK) private readonly clock: Clock,
	) {}

	public async execute(command: RequestMagicLinkCommand): Promise<MagicLinkRequestResponse> {
		const email: EmailAddress = EmailAddress.of(command.input.email);
		const secrets: MagicLinkSecrets = await this.issuer.secrets();

		await this.uow.runSystemOperation(MAGIC_LINK_REQUEST_OPERATION, command.actor, async (scope: IdentityScope): Promise<void> => {
			const account: UserAccount | null = await scope.accounts.findByEmail(email);
			if (account === null) {
				return;
			}
			this.flowSubject.identify(account.id);
			if (!account.canSignIn()) {
				return;
			}
			const now: EpochMs = this.clock.now();
			await scope.magicLinks.expireOpenLinksOf(account.id, now);
			await scope.magicLinks.add(this.issuer.linkFor(secrets, { id: this.ids.next(), userId: account.id }, now));
			await scope.emails.sendMagicLinkEmail(
				email.value,
				{ token: secrets.token, code: secrets.code, expiresInMinutes: Math.ceil(this.issuer.ttlMs / MS_PER_MINUTE) },
				command.input.clientType,
			);
		});
		return MAGIC_LINK_REQUEST_RESPONSE;
	}
}
