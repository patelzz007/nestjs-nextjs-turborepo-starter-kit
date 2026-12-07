import { Inject, Injectable, UnauthorizedException, type CanActivate } from "@nestjs/common";
import { AUTH_COOKIE_NAMES, isBrowserClientType, RefreshTokenInputSchema, type AuthClientType, type RefreshTokenPayload } from "@workspace/shared";
import type { FastifyRequest } from "fastify";

import { ValidationError } from "@kit/core";
import { OptionalRefreshTokenGuard as KitOptionalRefreshTokenGuard, RefreshTokenGuard as KitRefreshTokenGuard, type RefreshTokenGuardPorts } from "@kit/identity/nest";

import { RequestContextService, type RequestPrincipalAuthMethod } from "../../../../infrastructure/context/request-context";
import { ACCESS_TOKEN_VERIFIER, type AccessTokenVerifierPort } from "../../../../application/ports/access-token.port";
import { resolveRequestClientType } from "../client-type";

/** What a refresh-token reader needs from the request (a request without a payload has no body). */
export type RefreshTokenSource = Pick<FastifyRequest, "headers" | "query" | "cookies"> & Partial<Pick<FastifyRequest, "body">>;

/**
 * The raw refresh-token JWT a request presents, read ONLY from the source its
 * client type is allowed to use (ADR 029), or `undefined` when there is none:
 *
 * - browser client types (`web` / `admin` / `merchant`): the app-specific
 *   httpOnly cookie (`AUTH_COOKIE_NAMES`). A refresh token in the request
 *   BODY is rejected — 401 `REFRESH_TOKEN_TRANSPORT_MISMATCH` — never silently
 *   accepted or ignored, so a page script can never present a token it read
 *   somewhere as if it were the cookie.
 * - `mobile`: the `{ refreshToken }` request body. A cookie is never read.
 *
 * The body is untrusted input and is parsed here, at the boundary, with the
 * route's shared schema (`RefreshTokenInputSchema`: empty, absent or
 * `{ refreshToken }`); anything else is a 400 `VALIDATION_ERROR`.
 *
 * **How to use:** `readPresentedRefreshToken(request)`.
 * **Where to use:** the refresh guards (as the kit's transport port).
 * **Design:** Pure function over this product's cookie names and body schema (SRP).
 */
export function readPresentedRefreshToken(request: RefreshTokenSource): string | undefined {
	const body = RefreshTokenInputSchema.safeParse(request.body);
	if (!body.success) {
		throw new ValidationError({ message: "The request body must be empty or { refreshToken }." });
	}
	const bodyToken: string | undefined = body.data.refreshToken;
	const clientType: AuthClientType = resolveRequestClientType(request);

	if (!isBrowserClientType(clientType)) {
		return bodyToken;
	}
	if (bodyToken !== undefined) {
		throw new UnauthorizedException({
			message: "This client type presents its refresh token as an httpOnly cookie, never in the request body.",
			error: "REFRESH_TOKEN_TRANSPORT_MISMATCH",
		});
	}
	const cookie: string | undefined = request.cookies[AUTH_COOKIE_NAMES[clientType].refreshToken];
	return cookie === undefined || cookie.length === 0 ? undefined : cookie;
}

/**
 * How the request presented its refresh token, for the audit trail: the
 * browser cookie, or the `{ refreshToken }` body of client type `mobile`
 * ({@link readPresentedRefreshToken} accepts no other source per client type).
 *
 * **How to use:** `refreshTokenAuthMethod(request)`.
 * **Where to use:** binding the refresh-token principal.
 * **Design:** Pure function (SRP).
 */
export function refreshTokenAuthMethod(request: Pick<FastifyRequest, "headers" | "query">): Extract<RequestPrincipalAuthMethod, "REFRESH_COOKIE" | "REFRESH_BODY"> {
	return isBrowserClientType(resolveRequestClientType(request)) ? "REFRESH_COOKIE" : "REFRESH_BODY";
}

/**
 * This product's refresh-token ports: the client-type transport, the token service, and the request context.
 *
 * **Design:** Adapter — the API's collaborators shaped as the kit's `RefreshTokenGuardPorts` (DIP).
 */
function refreshPorts(tokenService: AccessTokenVerifierPort, requestContext: RequestContextService): RefreshTokenGuardPorts<FastifyRequest, RefreshTokenPayload> {
	return {
		presentedRefreshToken: readPresentedRefreshToken,
		verify: (token: string): Promise<RefreshTokenPayload> => tokenService.verifyRefreshToken(token),
		bind: (request: FastifyRequest, payload: RefreshTokenPayload): void => {
			request.user = payload;
			requestContext.bindPrincipal({
				userId: payload.sub,
				impersonatorId: undefined,
				impersonationSessionId: undefined,
				authMethod: refreshTokenAuthMethod(request),
				// The refresh token's `jti` is its session (refresh-token row) id (ADR 034).
				sessionId: payload.jti,
				identity: { email: payload.email, fullName: undefined },
			});
		},
	};
}

/**
 * Guard that validates the refresh-token JWT a request presents.
 *
 * - Reads the refresh token from the source the request's client type may
 *   use ({@link readPresentedRefreshToken}: the app's httpOnly cookie for
 *   browsers, the `{ refreshToken }` body for `mobile`)
 * - Verifies the token and extracts the `RefreshTokenPayload`
 * - Attaches the decoded payload to `request.user` and binds the token
 *   subject as the request-context principal (ADR 017)
 *
 * **How to use:** `@UseGuards(RefreshTokenGuard)` on the refresh route.
 * **Where to use:** token refresh.
 * **Design:** Inheritance — `@kit/identity`'s `RefreshTokenGuard` with this product's ports; restates
 * `implements CanActivate` for the Nest lint plugin.
 */
@Injectable()
export class RefreshTokenGuard extends KitRefreshTokenGuard<FastifyRequest, RefreshTokenPayload> implements CanActivate {
	/**
	 * Binds the kit guard to the token service and the request context.
	 *
	 * **How to use:** Nest injects both.
	 * **Where to use:** the refresh route and guard tests.
	 * **Design:** Adapter (DIP).
	 */
	public constructor(@Inject(ACCESS_TOKEN_VERIFIER) tokenService: AccessTokenVerifierPort, requestContext: RequestContextService) {
		super(refreshPorts(tokenService, requestContext));
	}
}

/**
 * Like {@link RefreshTokenGuard}, but never blocks on a MISSING or INVALID
 * token: with a valid refresh token the payload is attached to `request.user`
 * (and bound as the principal); with a missing, invalid or expired one the
 * request proceeds anonymously.
 *
 * For `POST /auth/logout`, which must be idempotent: a client whose refresh
 * token is gone (expired, or a guest) still gets its stale httpOnly cookies
 * cleared — JavaScript cannot clear them itself — instead of a 401 that left
 * them in place.
 *
 * A token presented through the WRONG source for the client type (401
 * `REFRESH_TOKEN_TRANSPORT_MISMATCH`) and a malformed body (400) still fail:
 * they are client errors, not an absent session.
 *
 * **How to use:** `@UseGuards(OptionalRefreshTokenGuard)` on the logout route.
 * **Where to use:** logout.
 * **Design:** Inheritance — `@kit/identity`'s `OptionalRefreshTokenGuard` wrapping the strict guard above
 * (composition); restates `implements CanActivate` for the Nest lint plugin.
 */
@Injectable()
export class OptionalRefreshTokenGuard extends KitOptionalRefreshTokenGuard<FastifyRequest, RefreshTokenPayload> implements CanActivate {
	/**
	 * Builds the strict guard it wraps from the same collaborators.
	 *
	 * **How to use:** Nest injects both.
	 * **Where to use:** the logout route and guard tests.
	 * **Design:** Composition (the strict guard does the reading and verifying).
	 */
	public constructor(@Inject(ACCESS_TOKEN_VERIFIER) tokenService: AccessTokenVerifierPort, requestContext: RequestContextService) {
		super(new RefreshTokenGuard(tokenService, requestContext), { presentedRefreshToken: readPresentedRefreshToken });
	}
}
