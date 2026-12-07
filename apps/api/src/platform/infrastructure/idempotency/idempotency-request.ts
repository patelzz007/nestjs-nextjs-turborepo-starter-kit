// ============================================
// platform/infrastructure/idempotency/idempotency-request.ts — the API's half of an Idempotency-Key scope
// ============================================
// Key parsing, the request fingerprint, the body rule and the scope's hashing are @kit/idempotency's (ADR 061);
// import them from the kit. Only WHO and WHICH TENANT are this API's: they come from its verified request context.
//
// Design: Adapter (the API's request context → the kit's `IdempotencyScopeParts`), SRP (scope naming only).

import { buildIdempotencyScope } from "@kit/idempotency";

import type { RequestContext } from "../context/request-context";
import { IDEMPOTENCY_SCOPE_MAX_LENGTH } from "./idempotency.constants";

/** Placeholder for an absent tenant component in a scope (never a valid id). */
const NO_TENANT_COMPONENT = "-";

/**
 * The namespace a key lives in: WHO is calling, for WHICH tenant, on WHICH endpoint. All three come from the
 * server-verified request context (ADR 017) — never from raw headers — so one caller can never replay another
 * caller's response, nor the same caller's response from another tenant/location.
 *
 * - user principal → `user:<id>` (plus `:as:<impersonator>` while impersonating)
 * - API-key principal (POS / `@AllowApiKeyAuth()`) → `key:<apiKeyId>`
 * - tenant → the verified tenant / location (API keys: the key's tenant)
 *
 * Over-long scopes are hashed to fit the `VarChar(200)` column.
 *
 * **How to use:** `buildRequestIdempotencyScope(requestContext.current(), request.method, routeTemplate)`.
 * **Where to use:** the idempotency HTTP ports and the HTTP-audit seed — anywhere a key's scope is named.
 * **Design:** Adapter over the kit's `buildIdempotencyScope` (DIP: the kit never sees the request context).
 */
export function buildRequestIdempotencyScope(context: RequestContext | undefined, method: string, routeTemplate: string): string {
	return buildIdempotencyScope({ principal: describePrincipal(context), tenant: describeTenant(context), method, route: routeTemplate }, IDEMPOTENCY_SCOPE_MAX_LENGTH);
}

/**
 * The scope's WHO: `user:<id>` (plus `:as:<impersonator>`), `key:<apiKeyId>`, or `undefined` when nobody is signed in
 * (the kit then refuses with `IdempotencyPrincipalRequiredError`).
 *
 * **Design:** Pure function (SRP: principal naming only).
 */
function describePrincipal(context: RequestContext | undefined): string | undefined {
	const user = context?.principal;
	if (user !== undefined) {
		return user.impersonatorId === undefined ? `user:${user.userId}` : `user:${user.userId}:as:${user.impersonatorId}`;
	}
	const apiKey = context?.apiKey;
	return apiKey === undefined ? undefined : `key:${apiKey.apiKeyId}`;
}

/**
 * The scope's WHICH TENANT: `org:<id>:loc:<id>`, with `-` for an absent part (an API key falls back to its tenant).
 *
 * **Design:** Pure function (SRP: tenant naming only).
 */
function describeTenant(context: RequestContext | undefined): string {
	const tenant = context?.tenant;
	const tenantId: string | undefined = tenant?.tenantId ?? context?.apiKey?.tenantId;
	return [`org:${tenantId ?? NO_TENANT_COMPONENT}`, `loc:${tenant?.locationId ?? NO_TENANT_COMPONENT}`].join(":");
}
