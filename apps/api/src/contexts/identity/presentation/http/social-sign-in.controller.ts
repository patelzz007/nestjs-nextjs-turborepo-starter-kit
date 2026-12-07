import { Delete, Get, Headers, HttpCode, HttpStatus, Inject, Post, Req, Res, UseInterceptors } from "@nestjs/common";
import { CommandBus } from "@nestjs/cqrs";
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiResponse, ApiTags } from "@nestjs/swagger";
import {
	type AuthClientTypeQuery,
	type LinkedSocialIdentity,
	type LinkedSocialIdentityList,
	type SocialCompleteInput,
	type SocialIdentityMessageResponse,
	type SocialIdentityPathInput,
	type SocialProviderAnswer,
	type SocialProvidersResponse,
	type SocialStartInput,
	type SocialStartResponse,
	apiContract,
	AuthClientTypeQuerySchema,
	LinkedSocialIdentityListSchema,
	LinkedSocialIdentitySchema,
	LoginClientResponseSchema,
	SocialIdentityMessageResponseSchema,
	SocialIdentityPathSchema,
	SocialProviderAnswerSchema,
	SocialProvidersResponseSchema,
	SocialStartResponseSchema,
} from "@workspace/shared";
import type { FastifyReply, FastifyRequest } from "fastify";

import { ApiErrorResponseDto, SkipEnvelope, ZodBody, ZodParams, ZodQuery, ZodResponse } from "@kit/http";
import { AUTH_FLOW_RECORDER, type AuthFlowRecorder } from "../../../../platform/application/ports/access-token.port";
import { TrackAuthFlow } from "../../../../platform/presentation/http/security/decorators/track-auth-flow.decorator";
import { clientTypeFromHeaderOrQuery } from "./auth-flow-client-type";
import type { ActorContext } from "../../../../platform/application/actor-context";
import { PRINCIPAL_LOOKUP_OPERATION } from "../../../../platform/application/shared-system-operations";
import { CurrentActor } from "../../../../platform/presentation/http/security/current-actor.decorator";
import { GetUser } from "../../../../platform/presentation/http/security/decorators/get-user.decorator";
import { self } from "../../../../platform/presentation/http/security/decorators/permission-target";
import { PublicOperation } from "../../../../platform/presentation/http/security/decorators/public-operation.decorator";
import { Public } from "../../../../platform/presentation/http/security/decorators/public.decorator";
import { RequirePermission } from "../../../../platform/presentation/http/security/decorators/require-permission.decorator";
import { SkipMutationIntent } from "../../../../platform/presentation/http/security/decorators/skip-mutation-intent.decorator";
import { SetAuthCookiesInterceptor } from "../../../../platform/presentation/http/security/interceptors/set-auth-cookies.interceptor";
import { readSessionDeviceContext } from "../../../../platform/presentation/http/security/session-device-context";
import { RATE_LIMIT_POLICY, RateLimit } from "../../../../platform/presentation/http/security/throttling/rate-limit.decorator";
import { ApiController } from "../../../../platform/presentation/http/versioning/api-controller.decorator";
import { CompleteSocialLinkCommand } from "../../application/commands/complete-social-link/complete-social-link.command";
import { CompleteSocialSignInCommand, type SocialSignInResult } from "../../application/commands/complete-social-sign-in/complete-social-sign-in.command";
import { StartSocialSignInCommand } from "../../application/commands/start-social-sign-in/start-social-sign-in.command";
import { UnlinkSocialIdentityCommand } from "../../application/commands/unlink-social-identity/unlink-social-identity.command";
import { SOCIAL_RETURN_OPERATION, SOCIAL_START_OPERATION } from "../../application/ports/identity.tokens";
import { SocialIdentitiesApplicationService } from "../../application/services/social-identities.application-service";
import { SocialReturnApplicationService } from "../../application/services/social-return.application-service";
import { TOKEN_DELIVERY_DESCRIPTION } from "./token-delivery.constants";

const PUBLIC_ACTOR = { allowAnonymous: true };

const CLIENT_TYPE_HEADER_DESCRIPTION =
	"The app signing in, exactly as for POST /auth/login: 'admin' or 'merchant' apply their sign-in gates and return to that app's callback page; 'mobile' returns to the deep link in the body and delivers tokens in the body.";

/**
 * Social sign-in (@kit/social-sign-in): Google, Apple, Microsoft, GitHub and Facebook. A page starts a sign-in (and
 * keeps the binding secret it is given), the provider sends the person to `/auth/social/return` — the one redirect URI
 * registered at every provider — which sends them back to the page, and the page completes it. Completing answers
 * exactly what `POST /auth/login` answers. The signed-in user links and unlinks providers from the security page.
 */
@ApiTags("Auth")
@ApiController("/auth")
export class SocialSignInController {
	public constructor(
		private readonly commandBus: CommandBus,
		private readonly identities: SocialIdentitiesApplicationService,
		private readonly returns: SocialReturnApplicationService,
		/** Read by `@TrackAuthFlow`: completing a social sign-in is a sign-in, recorded as the `login` flow. */
		@Inject(AUTH_FLOW_RECORDER) private readonly authEvents: AuthFlowRecorder,
	) {}

	@Public()
	@Get("/social/providers")
	@ApiOperation({ summary: "The sign-in providers this deployment offers, in button order (empty when none is configured)" })
	@ZodResponse(SocialProvidersResponseSchema, { description: "The configured providers" })
	public providers(): SocialProvidersResponse {
		return this.identities.providers();
	}

	@RateLimit(RATE_LIMIT_POLICY.login)
	@Public()
	@PublicOperation(SOCIAL_START_OPERATION)
	@SkipMutationIntent()
	@Post("/social/start")
	@ApiOperation({ summary: "Start a social sign-in: answers the provider's URL and the binding secret the page keeps until it returns" })
	@ApiHeader({ name: "x-client-type", required: false, description: CLIENT_TYPE_HEADER_DESCRIPTION })
	@ZodResponse(SocialStartResponseSchema, { status: HttpStatus.CREATED, description: "Open the URL; keep the binding" })
	@ApiResponse({ status: 404, type: ApiErrorResponseDto, description: "The provider is not configured" })
	public async start(
		@ZodBody(apiContract.auth.socialStart.input) body: SocialStartInput,
		@Headers("x-client-type") headerClientType: string | undefined,
		@ZodQuery(AuthClientTypeQuerySchema) query: AuthClientTypeQuery,
		@CurrentActor(PUBLIC_ACTOR) actor: ActorContext,
	): Promise<SocialStartResponse> {
		return this.commandBus.execute(
			new StartSocialSignInCommand(actor, {
				provider: body.provider,
				intent: { purpose: "SIGN_IN" },
				clientType: headerClientType ?? query.client_type,
				returnUrl: body.returnUrl,
			}),
		);
	}

	@Public()
	@PublicOperation(SOCIAL_RETURN_OPERATION)
	// A redirect writes its own reply (no JSON body, so no response contract): a reviewed pass-through (ADR 022).
	@SkipEnvelope()
	@Get("/social/return")
	@ApiOperation({ summary: "The provider's redirect URI: sends the person back to the app that started the sign-in (303)" })
	@ApiResponse({ status: HttpStatus.SEE_OTHER, description: "To the app's callback page (or the phone's deep link) with the state and the code or error" })
	public async returnByQuery(
		@ZodQuery(SocialProviderAnswerSchema) answer: SocialProviderAnswer,
		@Res() reply: FastifyReply,
		@CurrentActor(PUBLIC_ACTOR) actor: ActorContext,
	): Promise<void> {
		await reply.redirect(await this.returns.destination(actor, answer), HttpStatus.SEE_OTHER);
	}

	@RateLimit(RATE_LIMIT_POLICY.login)
	@Public()
	@PublicOperation(SOCIAL_RETURN_OPERATION)
	@SkipMutationIntent()
	@SkipEnvelope()
	@Post("/social/return")
	@ApiOperation({ summary: "The provider's redirect URI for a form post (Apple's `response_mode=form_post`): as GET, 303 to the app" })
	@ApiResponse({ status: HttpStatus.SEE_OTHER, description: "As GET, for Apple's form post" })
	public async returnByFormPost(
		@ZodBody(SocialProviderAnswerSchema) answer: SocialProviderAnswer,
		@Res() reply: FastifyReply,
		@CurrentActor(PUBLIC_ACTOR) actor: ActorContext,
	): Promise<void> {
		// Apple posts its answer as a form (`response_mode=form_post`) when it is asked for name and email.
		await reply.redirect(await this.returns.destination(actor, answer), HttpStatus.SEE_OTHER);
	}

	@RateLimit(RATE_LIMIT_POLICY.login)
	@Public()
	@PublicOperation(PRINCIPAL_LOOKUP_OPERATION)
	@SkipMutationIntent()
	@Post("/social/complete")
	@ApiOperation({ summary: "Complete a social sign-in with what the provider sent back and the kept binding" })
	@ApiHeader({ name: "x-client-type", required: false, description: CLIENT_TYPE_HEADER_DESCRIPTION })
	@ZodResponse(LoginClientResponseSchema, { status: HttpStatus.CREATED, description: "Login result" + TOKEN_DELIVERY_DESCRIPTION })
	@ApiResponse({ status: 401, type: ApiErrorResponseDto, description: "The sign-in could not be completed, or the provider account is linked to no account" })
	@ApiResponse({ status: 502, type: ApiErrorResponseDto, description: "The provider could not be reached" })
	@UseInterceptors(SetAuthCookiesInterceptor)
	@TrackAuthFlow({ flow: "login", clientType: clientTypeFromHeaderOrQuery })
	public async complete(
		@ZodBody(apiContract.auth.socialComplete.input) body: SocialCompleteInput,
		@Headers("x-client-type") headerClientType: string | undefined,
		@ZodQuery(AuthClientTypeQuerySchema) query: AuthClientTypeQuery,
		@Req() req: FastifyRequest,
		@CurrentActor(PUBLIC_ACTOR) actor: ActorContext,
	): Promise<SocialSignInResult> {
		return this.commandBus.execute(
			new CompleteSocialSignInCommand(actor, { proof: body, clientType: headerClientType ?? query.client_type, device: readSessionDeviceContext(req) }),
		);
	}

	@RateLimit(RATE_LIMIT_POLICY.authenticatedMutation)
	@ApiBearerAuth()
	@Post("/social/link/start")
	@RequirePermission("UPDATE", "USER", { resourceId: self(), description: "A user starts linking a sign-in provider to their own account" })
	@ApiOperation({ summary: "Start linking a provider to the caller's account (403 during impersonation)" })
	@ApiHeader({ name: "x-client-type", required: false, description: CLIENT_TYPE_HEADER_DESCRIPTION })
	@ZodResponse(SocialStartResponseSchema, { status: HttpStatus.CREATED, description: "Open the URL; keep the binding" })
	public async startLink(
		@GetUser("sub") userId: string,
		@ZodBody(apiContract.auth.socialLinkStart.input) body: SocialStartInput,
		@Headers("x-client-type") headerClientType: string | undefined,
		@CurrentActor() actor: ActorContext,
	): Promise<SocialStartResponse> {
		return this.commandBus.execute(
			new StartSocialSignInCommand(actor, { provider: body.provider, intent: { purpose: "LINK", userId }, clientType: headerClientType, returnUrl: body.returnUrl }),
		);
	}

	@RateLimit(RATE_LIMIT_POLICY.authenticatedMutation)
	@ApiBearerAuth()
	@Post("/social/link/complete")
	@RequirePermission("UPDATE", "USER", { resourceId: self(), description: "A user links a sign-in provider to their own account" })
	@ApiOperation({ summary: "Complete linking a provider to the caller's account" })
	@ZodResponse(LinkedSocialIdentitySchema, { status: HttpStatus.CREATED, description: "The new link" })
	@ApiResponse({ status: 401, type: ApiErrorResponseDto, description: "The link could not be completed" })
	@ApiResponse({ status: 409, type: ApiErrorResponseDto, description: "CONFLICT — this provider account is already linked" })
	public async completeLink(
		@GetUser("sub") userId: string,
		@ZodBody(apiContract.auth.socialLinkComplete.input) body: SocialCompleteInput,
		@CurrentActor() actor: ActorContext,
	): Promise<LinkedSocialIdentity> {
		return this.commandBus.execute(new CompleteSocialLinkCommand(actor, { userId, proof: body }));
	}

	@ApiBearerAuth()
	@Get("/social/identities")
	@RequirePermission("READ", "USER", { resourceId: self(), description: "A user lists the sign-in providers linked to their own account" })
	@ApiOperation({ summary: "List the provider accounts linked to the caller's account, oldest first" })
	@ZodResponse(LinkedSocialIdentityListSchema, { description: "The caller's linked provider accounts" })
	public listIdentities(@GetUser("sub") userId: string, @CurrentActor() actor: ActorContext): Promise<LinkedSocialIdentityList> {
		return this.identities.list(actor, userId);
	}

	@RateLimit(RATE_LIMIT_POLICY.authenticatedMutation)
	@ApiBearerAuth()
	@Delete("/social/identities/:identityId")
	@HttpCode(HttpStatus.OK)
	@RequirePermission("UPDATE", "USER", { resourceId: self(), description: "A user unlinks a sign-in provider from their own account" })
	@ApiOperation({ summary: "Unlink one of the caller's provider accounts (soft delete; 404 for any id that is not one of them)" })
	@ZodResponse(SocialIdentityMessageResponseSchema, { description: "The provider account is unlinked" })
	public unlinkIdentity(
		@GetUser("sub") userId: string,
		@ZodParams(SocialIdentityPathSchema) params: SocialIdentityPathInput,
		@CurrentActor() actor: ActorContext,
	): Promise<SocialIdentityMessageResponse> {
		return this.commandBus.execute(new UnlinkSocialIdentityCommand(actor, { userId, identityId: params.identityId }));
	}
}
