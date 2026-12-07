import { AccessTokenPayloadSchema, type AccessTokenPayload, type RefreshTokenPayload } from "@workspace/shared";
import type { FastifyRequest } from "fastify";

import {
	deviceLabel,
	principalUserId as kitPrincipalUserId,
	resolveRequestPrincipal as kitResolveRequestPrincipal,
	scopeTenantId as kitScopeTenantId,
	type PrincipalModel,
	type RequestPrincipal as KitRequestPrincipal,
	type RequestPrincipalDecision as KitRequestPrincipalDecision,
} from "@kit/identity";

import { ActorContextSchema, RequestMetadataSchema, type ActorContext, type RequestMetadata } from "../../../application/actor-context";
import { auditDeviceFields, UNMATCHED_ENDPOINT } from "../../../infrastructure/audit/http-audit-entry";
import type { RequestActorResolution, RequestApiKeyPrincipal, RequestContext } from "../../../infrastructure/context/request-context";
import { anonymousRlsContext, apiKeyRlsContext, userRlsContext, type RlsContext } from "../../../../prisma/rls-context";
import { isAuthenticatedUser, type AuthenticatedUser } from "../../../../types/authenticated-user";

/** How an authenticated user is scoped in Postgres. */
export type UserAccessScope = "tenant";

/** Who is calling, as the guards verified it (`@kit/identity`'s principal, bound to this product's key and user). */
export type RequestPrincipal = KitRequestPrincipal<RequestApiKeyPrincipal, AuthenticatedUser, UserAccessScope>;

/**
 * THE per-request access decision. `RlsInterceptor` scopes the database from it
 * ({@link rlsContextForPrincipal}) and `@CurrentActor()` hands handlers the actor
 * built from it ({@link actorForPrincipal}), so the two can never disagree.
 * Its tenant is the guard-verified `requestTenantId` (bound only after the route's `:tenantSlug` resolved and the
 * caller's membership or support grant was verified; `null` when none), never a client-supplied id.
 */
export type RequestPrincipalDecision = KitRequestPrincipalDecision<RequestApiKeyPrincipal, AuthenticatedUser, UserAccessScope>;

/** The verified facts a decision is made from. */
export interface RequestPrincipalFacts {
	readonly user: FastifyRequest["user"];
	readonly apiKey: RequestApiKeyPrincipal | undefined;
	readonly requestTenantId: string | undefined;
}

/**
 * How this product tells a full access-token user from a refresh-token subject, and scopes a user: a superadmin is
 * not a database superuser (platform routes name their own operation), so every user is tenant-scoped.
 */
const PRINCIPAL_MODEL: PrincipalModel<AuthenticatedUser, RefreshTokenPayload, UserAccessScope> = {
	isUser: (payload: AuthenticatedUser | RefreshTokenPayload): payload is AuthenticatedUser => isAuthenticatedUser(payload),
	accessScopeOf: (): UserAccessScope => "tenant",
};

/**
 * A verified API key first, then the access token's user, then a refresh-token subject, then nobody.
 *
 * **How to use:** `resolveRequestPrincipal({ user, apiKey, requestTenantId })`.
 * **Where to use:** the RLS interceptor, once per request.
 * **Design:** Adapter over `@kit/identity`'s `resolveRequestPrincipal` with this product's principal model.
 */
export function resolveRequestPrincipal(facts: RequestPrincipalFacts): RequestPrincipalDecision {
	return kitResolveRequestPrincipal({ apiKey: facts.apiKey, user: facts.user, requestTenantId: facts.requestTenantId }, PRINCIPAL_MODEL);
}

/**
 * The person behind a request, recorded on a route operation's audit line: a user or a refresh-token subject; null
 * for a key or anonymous.
 *
 * **How to use:** `principalUserId(decision)`.
 * **Where to use:** route operation audit lines.
 * **Design:** Adapter over the kit's `principalUserId` (a user's id is its `sub`).
 */
export function principalUserId(decision: RequestPrincipalDecision): string | null {
	return kitPrincipalUserId(decision, (user: AuthenticatedUser): string => user.sub);
}

/**
 * The tenant a request's database scope belongs to: an API key's own tenant, otherwise the verified request tenant.
 *
 * **How to use:** `scopeTenantId(decision)`.
 * **Where to use:** building the RLS scope and the actor.
 * **Design:** Adapter over the kit's `scopeTenantId`.
 */
export function scopeTenantId(decision: RequestPrincipalDecision): string | null {
	return kitScopeTenantId(decision, (apiKey: RequestApiKeyPrincipal): string => apiKey.tenantId);
}

/** The RLS scope of the request — the same scope `toRlsTransactionScope` derives from {@link actorForPrincipal}'s actor. */
export function rlsContextForPrincipal(decision: RequestPrincipalDecision): RlsContext {
	const { principal } = decision;
	const tenantId: string | null = scopeTenantId(decision);
	switch (principal.kind) {
		case "api_key":
			return apiKeyRlsContext(principal.apiKey.apiKeyId, principal.apiKey.tenantId, principal.apiKey.locationId);
		case "anonymous":
			return anonymousRlsContext(tenantId);
		case "token_subject":
			return userRlsContext(principal.userId, tenantId, false);
		case "user":
			// The request scope never requires a tenant: a customer has none, and RLS without one
			// already denies every tenant row. Tenant units of work still refuse early (`withRlsContext`).
			return userRlsContext(principal.user.sub, tenantId, false);
	}
}

/** The actor `@CurrentActor()` hands the handler. Never throws: a missing session id is recorded, raised only if asked for. */
export function actorForPrincipal(decision: RequestPrincipalDecision, request: RequestMetadata): RequestActorResolution {
	const { principal } = decision;
	const tenantId: string | null = scopeTenantId(decision);
	switch (principal.kind) {
		case "api_key":
			return {
				status: "resolved",
				actor: ActorContextSchema.parse({
					kind: "api_key",
					apiKeyId: principal.apiKey.apiKeyId,
					tenantId: principal.apiKey.tenantId,
					locationId: principal.apiKey.locationId,
					terminalId: principal.apiKey.terminalId ?? null,
					request,
				}),
			};
		case "anonymous":
			return { status: "anonymous", actor: ActorContextSchema.parse({ kind: "anonymous", tenantId, request }) };
		case "token_subject":
			return { status: "resolved", actor: ActorContextSchema.parse({ kind: "token_subject", userId: principal.userId, tenantId, request }) };
		case "user":
			return userActor(principal.user, principal.accessScope, tenantId, request);
	}
}

function userActor(user: AuthenticatedUser, accessScope: UserAccessScope, tenantId: string | null, request: RequestMetadata): RequestActorResolution {
	const payload: AccessTokenPayload = AccessTokenPayloadSchema.parse(user);
	const sessionId: string | null = sessionIdOf(payload);
	if (sessionId === null) {
		return { status: "unresolvable", reason: "Session id is required to build an actor context." };
	}
	const actor: ActorContext = ActorContextSchema.parse({
		kind: "user",
		userId: payload.sub,
		sessionId,
		tenantId,
		isSuperAdmin: payload.isSuperAdmin,
		accessScope,
		impersonatorUserId: payload.isImpersonating === true ? (payload.originalUserId ?? null) : null,
		request,
	});
	return { status: "resolved", actor };
}

function sessionIdOf(payload: AccessTokenPayload): string | null {
	if (payload.sid !== undefined) {
		return payload.sid;
	}
	if (payload.isImpersonating === true && payload.impersonationSessionId !== undefined) {
		return payload.impersonationSessionId;
	}
	return null;
}

/** Audit-facing request facts carried on every HTTP actor; of the request itself only its route template is read. */
export function buildRequestMetadata(request: Pick<FastifyRequest, "routeOptions">, context: RequestContext): RequestMetadata {
	const endpoint: string = request.routeOptions.url ?? UNMATCHED_ENDPOINT;
	const metadata: RequestMetadata = RequestMetadataSchema.parse({
		requestId: context.correlationId,
		ip: context.ip ?? null,
		userAgent: context.userAgent ?? null,
		deviceLabel: deviceLabelFromUserAgent(context.userAgent),
		endpoint,
	});
	return metadata;
}

function deviceLabelFromUserAgent(userAgent: string | undefined): string | null {
	if (userAgent === undefined) {
		return null;
	}
	const parsed = auditDeviceFields(userAgent);
	return deviceLabel(parsed.browserName, parsed.osName);
}
