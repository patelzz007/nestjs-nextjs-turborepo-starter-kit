// ============================================
// auth/oauth-callback.ts - the browser's half of an OAuth 2.0 / OpenID Connect return
// ============================================
// The API's redirect URI sends the person back with `?state=&code=` (or `?state=&error=`). The page reads the
// values (`oauthCallbackFrom`), and the sign-in form decides what to do with them (`oauthCallbackOutcome`): complete
// with the attempt this tab started, or refuse with a reason the product turns into words.
//
// Design: SRP — parsing and the decision table, free of React and of any product wording, so both are tested
// exhaustively; OCP — the product's own "expired" error codes are an option, not an edit.

import { singleQueryParam, type QueryParams } from "./query-params";

/** What an OAuth callback page was opened with; a missing (or repeated, or blank) parameter is `null`. */
export interface OAuthCallback {
	readonly state: string | null;
	readonly code: string | null;
	readonly error: string | null;
}

/** The error an authorization server answers when the person cancels (RFC 6749 §4.1.2.1). */
export const OAUTH_ACCESS_DENIED = "access_denied";

/**
 * Why a callback cannot be completed.
 *
 * - `cancelled` — the person cancelled at the provider (`access_denied`).
 * - `expired` — the attempt is over: one of the product's expired error codes, or no `state` / `code` to complete.
 * - `otherTab` — this tab did not start the attempt (or already completed it).
 * - `providerError` — any other error from the provider.
 */
export type OAuthCallbackRefusal = "cancelled" | "expired" | "otherTab" | "providerError";

/** A callback the form can complete with `attempt`, or why it cannot. */
export type OAuthCallbackOutcome<TAttempt> =
	| { readonly kind: "complete"; readonly state: string; readonly code: string; readonly attempt: TAttempt }
	| { readonly kind: "refused"; readonly reason: OAuthCallbackRefusal };

/** How {@link oauthCallbackOutcome} reads a callback. */
export interface OAuthCallbackOutcomeOptions<TAttempt> {
	/** The pending attempt this tab kept under `state`, removed as it is read (`PendingAttemptStore.take`). */
	readonly takeAttempt: (state: string) => TAttempt | null;
	/** Error codes the product's API sends when the answer matched no open attempt (for example `["expired"]`). */
	readonly expiredErrors?: readonly string[] | undefined;
}

/**
 * The provider's answer a callback page was opened with, or `undefined` when it carries none of `state`, `code` or
 * `error` (the page was opened by hand). Shapes are the API's to check.
 *
 * **How to use:** `const callback = oauthCallbackFrom(await searchParams);` in the page, then hand it to the form.
 * **Where to use:** every app's OAuth callback page.
 * **Design:** SRP — parsing only; completing is {@link oauthCallbackOutcome}'s.
 */
export function oauthCallbackFrom(params: QueryParams): OAuthCallback | undefined {
	const callback: OAuthCallback = {
		state: singleQueryParam(params, "state"),
		code: singleQueryParam(params, "code"),
		error: singleQueryParam(params, "error"),
	};
	return callback.state === null && callback.code === null && callback.error === null ? undefined : callback;
}

/**
 * The `state` the API put in a provider's authorization URL, or `""` when it has none.
 *
 * **How to use:** `store.remember(oauthStateOf(authorizationUrl), attempt);`.
 * **Where to use:** keying the pending attempt right before leaving for the provider.
 * **Design:** SRP — read from the URL the API built, the only place the state is given (no second source of truth).
 */
export function oauthStateOf(authorizationUrl: string): string {
	return new URL(authorizationUrl).searchParams.get("state") ?? "";
}

/**
 * What to do with `callback`: complete it with this tab's attempt, or the reason it is refused. The attempt is taken
 * only when there is something to complete, so a refused callback never spends it.
 *
 * **How to use:**
 * ```ts
 * const outcome = oauthCallbackOutcome(callback, { takeAttempt: (state) => store.take(state), expiredErrors: ["expired"] });
 * if (outcome.kind === "refused") show(MESSAGES[outcome.reason]); else complete(outcome);
 * ```
 * **Where to use:** the sign-in form, when opened on the callback page.
 * **Design:** SRP — the decision table in one place; DIP — the attempt store is a function, not a storage type;
 * OCP — product error codes come in as options.
 */
export function oauthCallbackOutcome<TAttempt>(callback: OAuthCallback, options: OAuthCallbackOutcomeOptions<TAttempt>): OAuthCallbackOutcome<TAttempt> {
	if (callback.error !== null) {
		return { kind: "refused", reason: refusalOfError(callback.error, options.expiredErrors ?? []) };
	}
	if (callback.state === null || callback.code === null) {
		return { kind: "refused", reason: "expired" };
	}
	const attempt = options.takeAttempt(callback.state);
	if (attempt === null) {
		return { kind: "refused", reason: "otherTab" };
	}
	return { kind: "complete", state: callback.state, code: callback.code, attempt };
}

/**
 * The refusal an `error` parameter means.
 *
 * **Design:** SRP — the error-code table, apart from the flow above.
 */
function refusalOfError(error: string, expiredErrors: readonly string[]): OAuthCallbackRefusal {
	if (error === OAUTH_ACCESS_DENIED) {
		return "cancelled";
	}
	return expiredErrors.includes(error) ? "expired" : "providerError";
}
