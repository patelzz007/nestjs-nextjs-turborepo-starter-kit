import { Command } from "@nestjs/cqrs";
import type { SocialStartResponse } from "@workspace/shared";

import type { SocialProvider } from "@kit/social-sign-in";
import type { ActorContext } from "../../../../../platform/application/actor-context";

/** Sign in (no account yet), or link a provider to the signed-in account `userId`. */
export type SocialStartPurpose = { readonly purpose: "SIGN_IN" } | { readonly purpose: "LINK"; readonly userId: string };

export interface StartSocialSignInInput {
	readonly provider: SocialProvider;
	readonly intent: SocialStartPurpose;
	readonly clientType: string | undefined;
	/** The phone's deep link back (ignored for browser apps, which return to their own callback page). */
	readonly returnUrl: string | undefined;
}

/** Start a social sign-in or link: store the attempt and answer the provider's URL and the page's binding secret. */
export class StartSocialSignInCommand extends Command<SocialStartResponse> {
	public constructor(
		public readonly actor: ActorContext,
		public readonly input: StartSocialSignInInput,
	) {
		super();
	}
}
