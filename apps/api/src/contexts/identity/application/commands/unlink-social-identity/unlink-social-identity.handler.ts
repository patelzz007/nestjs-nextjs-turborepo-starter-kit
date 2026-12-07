import { Inject, Logger } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import type { SocialIdentityMessageResponse } from "@workspace/shared";

import { CLOCK, type Clock } from "@kit/core";
import type { SocialIdentity } from "@kit/social-sign-in";
import type { UnitOfWork } from "../../../../../platform/application/unit-of-work.port";
import { SocialIdentityNotFoundError, SocialLinkDuringImpersonationError } from "../../../domain/errors/identity.errors";
import type { IdentityScope } from "../../identity-scope";
import { IDENTITY_UNIT_OF_WORK } from "../../ports/identity.tokens";
import { UnlinkSocialIdentityCommand } from "./unlink-social-identity.command";

export const SOCIAL_IDENTITY_UNLINKED_RESPONSE: SocialIdentityMessageResponse = { message: "Sign-in method unlinked" };

/**
 * Unlinks one of the caller's provider accounts: soft delete under the caller's own row-level security, which frees
 * the provider account to be linked again. The password and the other methods keep working, so unlinking never locks
 * anyone out. Any id that is not one of the caller's live links is 404; impersonating administrators may not unlink.
 */
@CommandHandler(UnlinkSocialIdentityCommand)
export class UnlinkSocialIdentityHandler implements ICommandHandler<UnlinkSocialIdentityCommand, SocialIdentityMessageResponse> {
	private readonly logger: Logger = new Logger(UnlinkSocialIdentityHandler.name);

	public constructor(
		@Inject(IDENTITY_UNIT_OF_WORK) private readonly uow: UnitOfWork<IdentityScope>,
		@Inject(CLOCK) private readonly clock: Clock,
	) {}

	public async execute(command: UnlinkSocialIdentityCommand): Promise<SocialIdentityMessageResponse> {
		const { actor, input } = command;
		if (actor.kind === "user" && actor.impersonatorUserId !== null) {
			throw new SocialLinkDuringImpersonationError();
		}
		await this.uow.run(actor, async (scope: IdentityScope): Promise<void> => {
			const identity: SocialIdentity | null = await scope.socialIdentities.findOwnedBy(input.identityId, input.userId);
			if (identity === null) {
				throw new SocialIdentityNotFoundError();
			}
			await scope.socialIdentities.unlink(identity, this.clock.now());
		});
		this.logger.log({ event: "social.identity.unlinked", userId: input.userId, identityId: input.identityId });
		return SOCIAL_IDENTITY_UNLINKED_RESPONSE;
	}
}
