import { Inject, Logger } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import type { EpochMs, LinkedSocialIdentity } from "@workspace/shared";

import { CLOCK, type Clock } from "@kit/core";
import { SocialIdentity } from "@kit/social-sign-in";
import type { UnitOfWork } from "../../../../../platform/application/unit-of-work.port";
import { SocialIdentityAlreadyLinkedError, SocialLinkDuringImpersonationError } from "../../../domain/errors/identity.errors";
import type { IdentityScope } from "../../identity-scope";
import type { IdGeneratorPort } from "../../ports/id-generator.port";
import { ID_GENERATOR, IDENTITY_UNIT_OF_WORK, SOCIAL_COMPLETE_OPERATION } from "../../ports/identity.tokens";
import { SocialAttemptConsumption } from "../../services/social-attempt-consumption";
import { linkedSocialIdentityOf } from "../../services/social-identities.application-service";
import { SOCIAL_PROVIDER_NAMES } from "../../services/social-provider-names";
import { CompleteSocialLinkCommand } from "./complete-social-link.command";

/**
 * Links a provider account to the signed-in account: the `LINK` attempt must be the caller's own (started from their
 * session, completed by the page holding its binding). A provider account already linked — to anyone — is refused
 * (409); unlinking it first frees it. Impersonating administrators may not link.
 */
@CommandHandler(CompleteSocialLinkCommand)
export class CompleteSocialLinkHandler implements ICommandHandler<CompleteSocialLinkCommand, LinkedSocialIdentity> {
	private readonly logger: Logger = new Logger(CompleteSocialLinkHandler.name);

	public constructor(
		@Inject(IDENTITY_UNIT_OF_WORK) private readonly uow: UnitOfWork<IdentityScope>,
		@Inject(ID_GENERATOR) private readonly ids: IdGeneratorPort,
		@Inject(CLOCK) private readonly clock: Clock,
		private readonly consumption: SocialAttemptConsumption,
	) {}

	public async execute(command: CompleteSocialLinkCommand): Promise<LinkedSocialIdentity> {
		const { actor, input } = command;
		if (actor.kind === "user" && actor.impersonatorUserId !== null) {
			throw new SocialLinkDuringImpersonationError();
		}
		const now: EpochMs = this.clock.now();
		const { profile } = await this.consumption.consume(actor, input.proof, "LINK", input.userId, now);
		const identity = SocialIdentity.link({ id: this.ids.next(), userId: input.userId, profile }, now);
		const linked: boolean = await this.uow.runSystemOperation(SOCIAL_COMPLETE_OPERATION, actor, async (scope: IdentityScope): Promise<boolean> => {
			const existing: SocialIdentity | null = await scope.socialIdentities.findByProviderSubject(profile.provider, profile.subject);
			return existing === null && (await scope.socialIdentities.add(identity));
		});
		if (!linked) {
			throw new SocialIdentityAlreadyLinkedError(SOCIAL_PROVIDER_NAMES[profile.provider]);
		}
		this.logger.log({ event: "social.identity.linked", provider: profile.provider, userId: input.userId });
		return linkedSocialIdentityOf(identity);
	}
}
