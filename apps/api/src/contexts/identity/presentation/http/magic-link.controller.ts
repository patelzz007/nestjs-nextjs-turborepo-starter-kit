import { Headers, HttpStatus, Inject, Post, Req, UseInterceptors } from "@nestjs/common";
import { CommandBus } from "@nestjs/cqrs";
import { ApiHeader, ApiOperation, ApiResponse, ApiTags } from "@nestjs/swagger";
import {
	type AuthClientTypeQuery,
	type MagicLinkCodeRedeemInput,
	type MagicLinkRedeemInput,
	type MagicLinkRequestInput,
	type MagicLinkRequestResponse,
	apiContract,
	AuthClientTypeQuerySchema,
	LoginClientResponseSchema,
	MagicLinkRequestResponseSchema,
} from "@workspace/shared";
import type { FastifyRequest } from "fastify";

import { ApiErrorResponseDto, ZodBody, ZodQuery, ZodResponse } from "@kit/http";
import type { ActorContext } from "../../../../platform/application/actor-context";
import { PRINCIPAL_LOOKUP_OPERATION } from "../../../../platform/application/shared-system-operations";
import { ApiController } from "../../../../platform/presentation/http/versioning/api-controller.decorator";
import { CurrentActor } from "../../../../platform/presentation/http/security/current-actor.decorator";
import { PublicOperation } from "../../../../platform/presentation/http/security/decorators/public-operation.decorator";
import { Public } from "../../../../platform/presentation/http/security/decorators/public.decorator";
import { SkipMutationIntent } from "../../../../platform/presentation/http/security/decorators/skip-mutation-intent.decorator";
import { SetAuthCookiesInterceptor } from "../../../../platform/presentation/http/security/interceptors/set-auth-cookies.interceptor";
import { readSessionDeviceContext } from "../../../../platform/presentation/http/security/session-device-context";
import { RATE_LIMIT_POLICY, RateLimit } from "../../../../platform/presentation/http/security/throttling/rate-limit.decorator";
import { RedeemMagicLinkCommand, type MagicLinkSignInResult } from "../../application/commands/redeem-magic-link/redeem-magic-link.command";
import { RequestMagicLinkCommand } from "../../application/commands/request-magic-link/request-magic-link.command";
import { MAGIC_LINK_REQUEST_OPERATION } from "../../application/ports/identity.tokens";
import { TOKEN_DELIVERY_DESCRIPTION } from "./token-delivery.constants";
import { AUTH_FLOW_RECORDER, type AuthFlowRecorder } from "../../../../platform/application/ports/access-token.port";
import { TrackAuthFlow } from "../../../../platform/presentation/http/security/decorators/track-auth-flow.decorator";
import { clientTypeFromHeaderOrQuery } from "./auth-flow-client-type";

const PUBLIC_ACTOR = { allowAnonymous: true };

const CLIENT_TYPE_HEADER_DESCRIPTION =
	"The app signing in, exactly as for POST /auth/login: 'admin' or 'merchant' apply their sign-in gates and make the link open that app; 'mobile' delivers tokens in the body.";

/**
 * Passwordless sign-in by email (@kit/magic-link): ask for a link, then sign in with its token (the page the email
 * opens) or its six-digit code (typed on another device). The redemption answers exactly what `POST /auth/login`
 * answers — a session, a second-factor challenge, or a pending new-device verification.
 */
@ApiTags("Auth")
@ApiController("/auth")
export class MagicLinkController {
	public constructor(
		private readonly commandBus: CommandBus,
		/** Read by `@TrackAuthFlow`: a redemption is a sign-in, recorded as the `login` flow like the password's. */
		@Inject(AUTH_FLOW_RECORDER) private readonly authEvents: AuthFlowRecorder,
	) {}

	@RateLimit(RATE_LIMIT_POLICY.credential)
	@Public()
	@PublicOperation(MAGIC_LINK_REQUEST_OPERATION)
	@SkipMutationIntent()
	@Post("/magic-link")
	@ApiOperation({ summary: "Email a single-use sign-in link and code (the same answer whether or not the account exists)" })
	@ApiHeader({ name: "x-client-type", required: false, description: CLIENT_TYPE_HEADER_DESCRIPTION })
	@ZodResponse(MagicLinkRequestResponseSchema, { status: HttpStatus.CREATED, description: "The link was sent if the account exists" })
	@TrackAuthFlow({ flow: "magic-link-request", clientType: clientTypeFromHeaderOrQuery })
	public async request(
		@ZodBody(apiContract.auth.magicLink.input) body: MagicLinkRequestInput,
		@Headers("x-client-type") headerClientType: string | undefined,
		@ZodQuery(AuthClientTypeQuerySchema) query: AuthClientTypeQuery,
		@CurrentActor(PUBLIC_ACTOR) actor: ActorContext,
	): Promise<MagicLinkRequestResponse> {
		return this.commandBus.execute(new RequestMagicLinkCommand(actor, { email: body.email, clientType: headerClientType ?? query.client_type }));
	}

	@RateLimit(RATE_LIMIT_POLICY.login)
	@Public()
	@PublicOperation(PRINCIPAL_LOOKUP_OPERATION)
	@SkipMutationIntent()
	@Post("/magic-link/redeem")
	@ApiOperation({ summary: "Sign in with a magic link's token" })
	@ApiHeader({ name: "x-client-type", required: false, description: CLIENT_TYPE_HEADER_DESCRIPTION })
	@ZodResponse(LoginClientResponseSchema, { status: HttpStatus.CREATED, description: "Login result" + TOKEN_DELIVERY_DESCRIPTION })
	@ApiResponse({ status: 401, type: ApiErrorResponseDto, description: "The link is invalid, used or expired" })
	@UseInterceptors(SetAuthCookiesInterceptor)
	@TrackAuthFlow({ flow: "login", clientType: clientTypeFromHeaderOrQuery })
	public async redeem(
		@ZodBody(apiContract.auth.magicLinkRedeem.input) body: MagicLinkRedeemInput,
		@Headers("x-client-type") headerClientType: string | undefined,
		@ZodQuery(AuthClientTypeQuerySchema) query: AuthClientTypeQuery,
		@Req() req: FastifyRequest,
		@CurrentActor(PUBLIC_ACTOR) actor: ActorContext,
	): Promise<MagicLinkSignInResult> {
		return this.commandBus.execute(
			new RedeemMagicLinkCommand(actor, {
				proof: { via: "token", token: body.token },
				clientType: headerClientType ?? query.client_type,
				device: readSessionDeviceContext(req),
			}),
		);
	}

	@RateLimit(RATE_LIMIT_POLICY.login)
	@Public()
	@PublicOperation(PRINCIPAL_LOOKUP_OPERATION)
	@SkipMutationIntent()
	@Post("/magic-link/redeem-code")
	@ApiOperation({ summary: "Sign in with a magic link's six-digit code (on another device)" })
	@ApiHeader({ name: "x-client-type", required: false, description: CLIENT_TYPE_HEADER_DESCRIPTION })
	@ZodResponse(LoginClientResponseSchema, { status: HttpStatus.CREATED, description: "Login result" + TOKEN_DELIVERY_DESCRIPTION })
	@ApiResponse({ status: 401, type: ApiErrorResponseDto, description: "The code is wrong, or the link is used, expired or spent by wrong codes" })
	@UseInterceptors(SetAuthCookiesInterceptor)
	@TrackAuthFlow({ flow: "login", clientType: clientTypeFromHeaderOrQuery })
	public async redeemCode(
		@ZodBody(apiContract.auth.magicLinkRedeemCode.input) body: MagicLinkCodeRedeemInput,
		@Headers("x-client-type") headerClientType: string | undefined,
		@ZodQuery(AuthClientTypeQuerySchema) query: AuthClientTypeQuery,
		@Req() req: FastifyRequest,
		@CurrentActor(PUBLIC_ACTOR) actor: ActorContext,
	): Promise<MagicLinkSignInResult> {
		return this.commandBus.execute(
			new RedeemMagicLinkCommand(actor, {
				proof: { via: "code", email: body.email, code: body.code },
				clientType: headerClientType ?? query.client_type,
				device: readSessionDeviceContext(req),
			}),
		);
	}
}
