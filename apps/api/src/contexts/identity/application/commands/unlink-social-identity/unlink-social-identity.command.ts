import { Command } from "@nestjs/cqrs";
import type { SocialIdentityMessageResponse } from "@workspace/shared";

import type { ActorContext } from "../../../../../platform/application/actor-context";

export interface UnlinkSocialIdentityInput {
	readonly userId: string;
	readonly identityId: string;
}

/** Unlink one of the caller's provider accounts (soft delete): it can no longer sign in. */
export class UnlinkSocialIdentityCommand extends Command<SocialIdentityMessageResponse> {
	public constructor(
		public readonly actor: ActorContext,
		public readonly input: UnlinkSocialIdentityInput,
	) {
		super();
	}
}
