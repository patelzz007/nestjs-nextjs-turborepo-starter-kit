import { Inject, Injectable, type CanActivate, type ExecutionContext } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { AUTH_COOKIE_NAMES, isBrowserClientType, type AccessTokenPayload, type AuthClientType } from "@workspace/shared";
import type { FastifyRequest } from "fastify";

import { readBearerToken } from "@kit/identity";
import { AccessTokenGuard, type PresentedAccessToken } from "@kit/identity/nest";

import { RequestContextService } from "../../../../infrastructure/context/request-context";
import { hasApiKeyAuthOnRequest } from "../api-keys/api-key-request";
import {
	ACCESS_TOKEN_STATE,
	ACCESS_TOKEN_VERIFIER,
	IMPERSONATION_TOKEN_CHECK,
	type AccessTokenStatePort,
	type AccessTokenVerifierPort,
	type ImpersonationTokenCheckPort,
} from "../../../../application/ports/access-token.port";
import { OPTIONAL_AUTH_KEY } from "../decorators/optional-auth.decorator";
import { IS_PUBLIC_KEY } from "../decorators/public.decorator";
import { resolveRequestClientType } from "../client-type";

export { readBearerToken };

/**
 * The access-token cookie of the request's client type, or `undefined`.
 *
 * Browser apps use isolated cookie pairs (`AUTH_COOKIE_NAMES`) so a logout in
 * one app does not clear the session in another. Client type `mobile` has no
 * cookie: it authenticates by `Authorization: Bearer` only (ADR 029), so a
 * `mobile` request never rides on an ambient cookie — which is what lets the
 * mutation-intent guard skip it.
 *
 * **How to use:** `readAccessTokenCookie(request)`.
 * **Where to use:** the auth guard and anything that must read the same cookie.
 * **Design:** Pure function over this product's cookie names (SRP).
 */
export function readAccessTokenCookie(request: Pick<FastifyRequest, "headers" | "query" | "cookies">): string | undefined {
	const clientType: AuthClientType = resolveRequestClientType(request);
	if (!isBrowserClientType(clientType)) {
		return undefined;
	}
	return request.cookies[AUTH_COOKIE_NAMES[clientType].accessToken];
}

/**
 * The token a request presents: the Bearer header first, then the client type's cookie.
 *
 * **Design:** SRP — this product's token transport, as the kit guard's port.
 */
function presentedAccessToken(request: FastifyRequest): PresentedAccessToken | undefined {
	const bearer = readBearerToken(request.headers.authorization);
	if (bearer !== undefined) {
		return { token: bearer, viaBearer: true };
	}
	const cookie = readAccessTokenCookie(request);
	return cookie === undefined || cookie.length === 0 ? undefined : { token: cookie, viaBearer: false };
}

/**
 * Guard that validates the JWT access token.
 *
 * Supports two authentication methods:
 * 1. **Cookie-based** (browser client types): the access-token cookie of the
 *    request's client type ({@link readAccessTokenCookie})
 * 2. **Bearer header** (client type `mobile`, Swagger UI, API clients):
 *    `Authorization: Bearer <token>` — the ONLY method for `mobile`
 *
 * The Bearer header takes priority over the cookie. If both are absent,
 * the guard throws an `UnauthorizedException`.
 *
 * Failure mapping:
 * - a missing, malformed, expired, or revoked token (stale `tokenVersion`,
 *   inactive/deleted account, revoked device session `sid` — ADR 034, ended
 *   impersonation session) → 401
 * - the revocation state could not be READ (database / cache outage) → 503
 *   `SERVICE_UNAVAILABLE`, never a 401 that would log a valid user out
 *
 * - Skips authentication for routes decorated with `@Public()`
 * - Attaches the decoded payload to `request.user` on the JWT path and binds
 *   the principal (user + impersonator) into the request context (ADR 017)
 *
 * **How to use:** first in the guard order after the pre-auth throttler.
 * **Where to use:** the API's global guards.
 * **Design:** Inheritance — `@kit/identity`'s `AccessTokenGuard` (the steps and the 401 / 503 split) with this
 * product's token service, revocation checks, cookies and request context as its ports; restates
 * `implements CanActivate` for the Nest lint plugin.
 */
@Injectable()
export class AuthGuard extends AccessTokenGuard<FastifyRequest, AccessTokenPayload> implements CanActivate {
	/**
	 * Binds the kit guard to the token service, the revocation state, impersonation sessions, the reflector and the
	 * request context.
	 *
	 * **How to use:** Nest injects all five; tests pass stand-ins.
	 * **Where to use:** the guard order and guard tests.
	 * **Design:** Adapter — Nest's DI on one side, the kit's ports on the other.
	 */
	public constructor(
		@Inject(ACCESS_TOKEN_VERIFIER) tokenService: AccessTokenVerifierPort,
		@Inject(ACCESS_TOKEN_STATE) accessTokenState: AccessTokenStatePort,
		@Inject(IMPERSONATION_TOKEN_CHECK) impersonationSessions: ImpersonationTokenCheckPort,
		reflector: Reflector,
		requestContext: RequestContextService,
	) {
		const flag = (key: string, context: ExecutionContext): boolean => reflector.getAllAndOverride<boolean>(key, [context.getHandler(), context.getClass()]);
		super({
			isPublic: (context: ExecutionContext): boolean => flag(IS_PUBLIC_KEY, context),
			isOptional: (context: ExecutionContext): boolean => flag(OPTIONAL_AUTH_KEY, context),
			authenticatedOtherwise: (request: FastifyRequest): boolean => hasApiKeyAuthOnRequest(request),
			presentedToken: presentedAccessToken,
			// Signature / expiry / claim-shape failures are all 401s from TokenService.
			verify: (token: string): Promise<AccessTokenPayload> => tokenService.verifyAccessToken(token),
			assertNotRevoked: async (payload: AccessTokenPayload): Promise<void> => {
				await accessTokenState.assertTokenValid(payload.sub, payload.tokenVersion, payload.sid);
				await impersonationSessions.assertLiveIfImpersonating(payload);
			},
			bind: (request: FastifyRequest, payload: AccessTokenPayload, viaBearer: boolean): void => {
				request.user = payload;
				requestContext.bindPrincipal({
					userId: payload.sub,
					impersonatorId: payload.isImpersonating === true ? payload.originalUserId : undefined,
					impersonationSessionId: payload.isImpersonating === true ? payload.impersonationSessionId : undefined,
					authMethod: viaBearer ? "BEARER_TOKEN" : "SESSION_COOKIE",
					sessionId: payload.sid,
					identity: { email: payload.email, fullName: payload.fullName },
				});
			},
		});
	}
}
