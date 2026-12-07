import { Command } from "@nestjs/cqrs";
import type { MagicLinkRequestResponse } from "@workspace/shared";

import type { ActorContext } from "../../../../../platform/application/actor-context";

export interface RequestMagicLinkInput {
	readonly email: string;
	/** The app asking (its link opens that app: web, admin or merchant). */
	readonly clientType: string | undefined;
}

/** Email a single-use sign-in link and its code: older open links expire and the new one is stored in one transaction. */
export class RequestMagicLinkCommand extends Command<MagicLinkRequestResponse> {
	public constructor(
		public readonly actor: ActorContext,
		public readonly input: RequestMagicLinkInput,
	) {
		super();
	}
}
