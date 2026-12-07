import { Command } from "@nestjs/cqrs";
import type { LoginRestrictedEnrollmentResponse, LoginServiceResponse, LoginTwoFactorPendingResponse, LoginVerificationPendingResponse } from "@workspace/shared";

import type { ActorContext } from "../../../../../platform/application/actor-context";
import type { SessionDeviceContext } from "../../../domain/value-objects/session-device.value-object";

/** What came back from the provider, and the secret the starting page kept. */
export interface SocialReturnProof {
	readonly state: string;
	readonly code: string;
	readonly binding: string;
}

export interface CompleteSocialSignInInput {
	readonly proof: SocialReturnProof;
	readonly clientType: string | undefined;
	readonly device: SessionDeviceContext;
}

export type SocialSignInResult = LoginServiceResponse | LoginRestrictedEnrollmentResponse | LoginTwoFactorPendingResponse | LoginVerificationPendingResponse;

/** Complete a social sign-in: the first factor, after which a second factor and login verification follow as after a password. */
export class CompleteSocialSignInCommand extends Command<SocialSignInResult> {
	public constructor(
		public readonly actor: ActorContext,
		public readonly input: CompleteSocialSignInInput,
	) {
		super();
	}
}
