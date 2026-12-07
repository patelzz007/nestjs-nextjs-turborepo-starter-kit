// ── Who is calling (GLOSSARY: principal) ─────────────────────────────────────────────────────────
// THE per-request access decision, as the guards verified it. A product derives its database scope and its handlers'
// actor from the same decision, so the two can never disagree.

/** Who is calling. */
export type RequestPrincipal<TApiKey, TUser, TAccessScope extends string> =
	| { readonly kind: "api_key"; readonly apiKey: TApiKey }
	| { readonly kind: "user"; readonly user: TUser; readonly accessScope: TAccessScope }
	/** A verified refresh token's subject (refresh / logout): no access token, no session, no role. */
	| { readonly kind: "token_subject"; readonly userId: string }
	| { readonly kind: "anonymous" };

/** The decision: the principal and the server-verified tenant (never a client-supplied id). */
export interface RequestPrincipalDecision<TApiKey, TUser, TAccessScope extends string> {
	readonly principal: RequestPrincipal<TApiKey, TUser, TAccessScope>;
	readonly tenantId: string | null;
}

/** The verified facts a decision is made from. */
export interface RequestPrincipalFacts<TApiKey, TUser, TSubject extends { readonly sub: string }> {
	/** A verified API key, if the request presented one. */
	readonly apiKey: TApiKey | undefined;
	/** The verified token payload: an access token's user, or only a refresh token's subject. */
	readonly user: TUser | TSubject | undefined;
	/** The tenant the authorization guard bound after verifying access to it. */
	readonly requestTenantId: string | undefined;
}

/** How the product tells a full user from a refresh-token subject, and scopes a user. */
export interface PrincipalModel<TUser, TSubject extends { readonly sub: string }, TAccessScope extends string> {
	/** Whether a verified payload is a full access-token user (not only a refresh token's subject). */
	isUser(payload: TUser | TSubject): payload is TUser;
	/** How an authenticated user is scoped. */
	accessScopeOf(user: TUser): TAccessScope;
}

/**
 * A verified API key first, then the access token's user, then a refresh-token subject, then nobody.
 *
 * **How to use:** `resolveRequestPrincipal({ apiKey, user, requestTenantId }, model)`.
 * **Where to use:** once per request, where the database scope and the actor are built.
 * **Design:** Pure function over a port (DIP); the fixed precedence is the security decision, so it lives here once.
 */
export function resolveRequestPrincipal<TApiKey, TUser, TSubject extends { readonly sub: string }, TAccessScope extends string>(
	facts: RequestPrincipalFacts<TApiKey, TUser, TSubject>,
	model: PrincipalModel<TUser, TSubject, TAccessScope>,
): RequestPrincipalDecision<TApiKey, TUser, TAccessScope> {
	return { principal: principalOf(facts, model), tenantId: facts.requestTenantId ?? null };
}

/**
 * The principal alone, by the fixed precedence.
 *
 * **Design:** SRP — the precedence, apart from the tenant binding.
 */
function principalOf<TApiKey, TUser, TSubject extends { readonly sub: string }, TAccessScope extends string>(
	facts: RequestPrincipalFacts<TApiKey, TUser, TSubject>,
	model: PrincipalModel<TUser, TSubject, TAccessScope>,
): RequestPrincipal<TApiKey, TUser, TAccessScope> {
	if (facts.apiKey !== undefined) {
		return { kind: "api_key", apiKey: facts.apiKey };
	}
	if (facts.user === undefined) {
		return { kind: "anonymous" };
	}
	if (model.isUser(facts.user)) {
		return { kind: "user", user: facts.user, accessScope: model.accessScopeOf(facts.user) };
	}
	return { kind: "token_subject", userId: facts.user.sub };
}

/**
 * The person behind a request — a user or a refresh-token subject — or null for an API key or an anonymous caller.
 *
 * **How to use:** `principalUserId(decision, (user) => user.sub)`.
 * **Where to use:** audit lines and logs.
 * **Design:** Pure function; reading a user's id is the product's (DIP).
 */
export function principalUserId<TApiKey, TUser, TAccessScope extends string>(
	decision: RequestPrincipalDecision<TApiKey, TUser, TAccessScope>,
	userIdOf: (user: TUser) => string,
): string | null {
	const { principal } = decision;
	if (principal.kind === "user") {
		return userIdOf(principal.user);
	}
	return principal.kind === "token_subject" ? principal.userId : null;
}

/**
 * The tenant a request's scope belongs to: an API key's own tenant, otherwise the verified request tenant.
 *
 * **How to use:** `scopeTenantId(decision, (key) => key.tenantId)`.
 * **Where to use:** building the database scope and the actor.
 * **Design:** Pure function; reading a key's tenant is the product's (DIP).
 */
export function scopeTenantId<TApiKey, TUser, TAccessScope extends string>(
	decision: RequestPrincipalDecision<TApiKey, TUser, TAccessScope>,
	tenantOfKey: (apiKey: TApiKey) => string,
): string | null {
	return decision.principal.kind === "api_key" ? tenantOfKey(decision.principal.apiKey) : decision.tenantId;
}
