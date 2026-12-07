import { Inject } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import type { SocialStartResponse } from "@workspace/shared";

import { CLOCK, type Clock } from "@kit/core";
import { SocialSignInAttempt, socialSignInSecrets } from "@kit/social-sign-in";
import type { UnitOfWork } from "../../../../../platform/application/unit-of-work.port";
import { SocialLinkDuringImpersonationError } from "../../../domain/errors/identity.errors";
import type { IdentityScope } from "../../identity-scope";
import type { IdGeneratorPort } from "../../ports/id-generator.port";
import { ID_GENERATOR, IDENTITY_UNIT_OF_WORK, SOCIAL_RETURN_URLS, SOCIAL_SIGN_IN, SOCIAL_START_OPERATION } from "../../ports/identity.tokens";
import type { SocialSignInPort } from "../../ports/social-sign-in.port";
import type { SocialReturnUrls } from "../../services/social-return-urls";
import { StartSocialSignInCommand } from "./start-social-sign-in.command";

/**
 * Starts a social sign-in (or a link to the signed-in account): fresh secrets (state, browser binding, PKCE pair,
 * nonce), the attempt stored with only the digests of the two secrets that leave the server, and the provider's URL.
 * An unconfigured provider is refused before anything is stored; an impersonating administrator may not link.
 */
@CommandHandler(StartSocialSignInCommand)
export class StartSocialSignInHandler implements ICommandHandler<StartSocialSignInCommand, SocialStartResponse> {
	public constructor(
		@Inject(IDENTITY_UNIT_OF_WORK) private readonly uow: UnitOfWork<IdentityScope>,
		@Inject(SOCIAL_SIGN_IN) private readonly social: SocialSignInPort,
		@Inject(SOCIAL_RETURN_URLS) private readonly returnUrls: SocialReturnUrls,
		@Inject(ID_GENERATOR) private readonly ids: IdGeneratorPort,
		@Inject(CLOCK) private readonly clock: Clock,
	) {}

	public async execute(command: StartSocialSignInCommand): Promise<SocialStartResponse> {
		const { actor, input } = command;
		if (input.intent.purpose === "LINK" && actor.kind === "user" && actor.impersonatorUserId !== null) {
			throw new SocialLinkDuringImpersonationError();
		}
		const returnUrl = this.returnUrls.forClient(input.clientType, input.returnUrl);
		const secrets = socialSignInSecrets();
		const authorizationUrl = this.social.authorizationUrl(input.provider, { state: secrets.state, codeChallenge: secrets.codeChallenge, nonce: secrets.nonce });
		const attempt = SocialSignInAttempt.start(
			{
				id: this.ids.next(),
				provider: input.provider,
				purpose: input.intent.purpose,
				userId: input.intent.purpose === "LINK" ? input.intent.userId : null,
				stateDigest: secrets.stateDigest,
				bindingDigest: secrets.bindingDigest,
				codeVerifier: secrets.codeVerifier,
				nonce: secrets.nonce,
				returnUrl,
			},
			this.clock.now(),
		);
		await this.uow.runSystemOperation(SOCIAL_START_OPERATION, actor, (scope: IdentityScope): Promise<void> => scope.socialAttempts.add(attempt));
		return { authorizationUrl, binding: secrets.binding };
	}
}
