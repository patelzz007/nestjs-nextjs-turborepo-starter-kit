import { AuthClientTypeSchema, BrowserClientTypeSchema, CLIENT_TYPE_HEADER, CLIENT_TYPE_QUERY_PARAM, FastifyQuerySchema, type AuthClientType } from "@workspace/shared";
import type { FastifyRequest } from "fastify";

import { ClientTypeResolver } from "@kit/identity";

/** The client type of a request that declares none (or an unknown one): the consumer web app, as before client types existed. */
export const DEFAULT_CLIENT_TYPE: AuthClientType = AuthClientTypeSchema.enum.web;

/** This product's client types for `@kit/identity`'s resolver: `X-Client-Type`, then `?client_type=`, else `web`. */
const CLIENT_TYPES: ClientTypeResolver<AuthClientType> = new ClientTypeResolver<AuthClientType>({
	schema: AuthClientTypeSchema,
	header: CLIENT_TYPE_HEADER,
	queryParam: CLIENT_TYPE_QUERY_PARAM,
	fallback: DEFAULT_CLIENT_TYPE,
	browserTypes: BrowserClientTypeSchema.options,
});

/**
 * The validated client type of a request — the ONE place the API decides it,
 * shared by the auth guard, the refresh guard, the token-delivery and
 * cookie-clearing interceptors, the mutation-intent guard and the mobile
 * version guard, so they can never disagree about a request.
 *
 * `X-Client-Type` first, then `?client_type=`; parsed with the shared
 * `AuthClientTypeSchema`. Absent or unrecognized values resolve to `web`
 * (exact, case-sensitive match — `Mobile` is not `mobile`).
 *
 * The client type selects a token TRANSPORT, never a permission (ADR 029):
 * declaring `mobile` from a browser only switches that request to bearer /
 * body tokens, which a page cannot obtain from its httpOnly cookies.
 *
 * **How to use:** `resolveRequestClientType(request)`.
 * **Where to use:** guards and interceptors.
 * **Design:** Adapter over `@kit/identity`'s `ClientTypeResolver`, bound to this product's client types.
 */
export function resolveRequestClientType(request: Pick<FastifyRequest, "headers" | "query">): AuthClientType {
	// Fastify types the query as `unknown`: parse it at this boundary; a malformed one reads as no query.
	return CLIENT_TYPES.resolve({ headers: request.headers, query: FastifyQuerySchema.safeParse(request.query).data });
}
