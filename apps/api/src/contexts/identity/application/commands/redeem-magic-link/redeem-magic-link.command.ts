import { Command } from "@nestjs/cqrs";
import type { LoginRestrictedEnrollmentResponse, LoginServiceResponse, LoginTwoFactorPendingResponse, LoginVerificationPendingResponse } from "@workspace/shared";

import type { ActorContext } from "../../../../../platform/application/actor-context";
import type { SessionDeviceContext } from "../../../domain/value-objects/session-device.value-object";

/** What the person presents: the link's token (they opened the email here) or its code (typed on another device). */
export type MagicLinkProof = { readonly via: "token"; readonly token: string } | { readonly via: "code"; readonly email: string; readonly code: string };

export interface RedeemMagicLinkInput {
	readonly proof: MagicLinkProof;
	readonly clientType: string | undefined;
	readonly device: SessionDeviceContext;
}

export type MagicLinkSignInResult = LoginServiceResponse | LoginRestrictedEnrollmentResponse | LoginTwoFactorPendingResponse | LoginVerificationPendingResponse;

/** Sign in with a magic link or its code: the first factor, after which a second factor and login verification follow as after a password. */
export class RedeemMagicLinkCommand extends Command<MagicLinkSignInResult> {
	public constructor(
		public readonly actor: ActorContext,
		public readonly input: RedeemMagicLinkInput,
	) {
		super();
	}
}
