// ============================================
// authenticator.ts — deciding what a presented API key means for one route
// ============================================
// Design: a pure use-case function over injected verifiers (Chain of Responsibility: the first verifier that knows
// the key decides; Dependency Inversion: lookups are the product's). The outcome is a discriminated union, so the
// product maps each case to its own HTTP answer and the kit never shapes an error body.

import { extractApiKey, isJwtShapedToken, type ApiKeyHeaders } from "./presented-key";

/** What a verified key carries: at least the scope that decides which routes it may call. */
export interface ApiKeyContext<TScope extends string> {
	readonly scope: TScope;
}

/** Looks a presented key up: its context, or null for an unknown, revoked or orphaned key. */
export interface ApiKeyVerifier<TContext> {
	verify(plaintext: string): Promise<TContext | null>;
}

/** Outcome of {@link authenticateApiKey}. */
export type ApiKeyAuthentication<TContext> =
	/** No key was presented (or a JWT was): leave the request to the other authentication. */
	| { readonly kind: "none" }
	/** A key was presented and no verifier knows it. */
	| { readonly kind: "invalid" }
	/** A valid key whose scope this route does not accept. */
	| { readonly kind: "scope_forbidden"; readonly context: TContext }
	| { readonly kind: "authenticated"; readonly context: TContext };

/**
 * Authenticates the key a request presents, if any. Verifiers are tried in order; the first that knows the key
 * decides.
 *
 * **How to use:** `const outcome = await authenticateApiKey(headers, [merchantKeys, posKeys], ["pos"]); switch (outcome.kind) …`.
 * **Where to use:** an API-key guard.
 * **Design:** Chain of Responsibility over {@link ApiKeyVerifier}s; result as a discriminated union (exhaustive at
 * the caller).
 */
export async function authenticateApiKey<TContext extends ApiKeyContext<string>>(
	headers: ApiKeyHeaders,
	verifiers: readonly ApiKeyVerifier<TContext>[],
	allowedScopes: readonly TContext["scope"][],
): Promise<ApiKeyAuthentication<TContext>> {
	const token = extractApiKey(headers);
	if (token === undefined || isJwtShapedToken(token)) {
		return { kind: "none" };
	}
	const context = await firstVerified(token, verifiers);
	if (context === null) {
		return { kind: "invalid" };
	}
	return allowedScopes.includes(context.scope) ? { kind: "authenticated", context } : { kind: "scope_forbidden", context };
}

/**
 * The context of the first verifier that knows `token`, or null.
 *
 * **Design:** the chain's walk (sequential, so a later verifier is never asked once one answers).
 */
async function firstVerified<TContext>(token: string, verifiers: readonly ApiKeyVerifier<TContext>[]): Promise<TContext | null> {
	for (const verifier of verifiers) {
		const context = await verifier.verify(token);
		if (context !== null) {
			return context;
		}
	}
	return null;
}
