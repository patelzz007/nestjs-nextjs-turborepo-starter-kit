import { Command } from "@nestjs/cqrs";
import type { LinkedSocialIdentity } from "@workspace/shared";

import type { ActorContext } from "../../../../../platform/application/actor-context";
import type { SocialReturnProof } from "../complete-social-sign-in/complete-social-sign-in.command";

export interface CompleteSocialLinkInput {
	readonly userId: string;
	readonly proof: SocialReturnProof;
}

/** Link the provider account that just signed in at the provider to the caller's account. */
export class CompleteSocialLinkCommand extends Command<LinkedSocialIdentity> {
	public constructor(
		public readonly actor: ActorContext,
		public readonly input: CompleteSocialLinkInput,
	) {
		super();
	}
}
