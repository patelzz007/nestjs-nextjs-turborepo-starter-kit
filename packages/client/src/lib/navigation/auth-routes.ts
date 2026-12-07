// ============================================
// lib/navigation/auth-routes.ts — which pages are auth / token / signed-in pages, and which `?redirect=` targets are
// safe (plan item F-03)
// ============================================
// web, admin and merchant each had their own copy of both rules; merchant's redirect check was the weakest (it only
// refused `//host` and `/\host`). One implementation now serves all three: each app supplies its own route TABLE and
// ALLOW-LIST, the rules themselves live here once.
//
// Design (OOP / SOLID):
// - SRP: `AuthRouteClassifier` only classifies paths; `resolveSafeRedirect` only judges a redirect target.
// - OCP: an app changes its route table or allow-list (data / a predicate), never this code.
// - DIP: the redirect check depends on an injected `isAllowedPath` predicate (Strategy), not on any app's routes.
// - Encapsulation: the classifier keeps its table private and exposes three questions.

import { isPathWithin } from "@workspace/ui/lib/core/path-match";

/**
 * The three route lists an app's proxy and client auth wrapper decide on. Every entry is a path prefix, matched
 * segment-aware (`/auth/login` matches `/auth/login?x=1`, never `/auth/loginx`).
 */
export interface AuthRouteTable {
	/** Pages rendered outside the signed-in shell (sign-in, password reset, token links, …). */
	readonly authPrefixes: readonly string[];
	/** One-shot token links that must run even when a session cookie is already set (a subset of `authPrefixes`). */
	readonly tokenAuthPrefixes: readonly string[];
	/** Pages that need a session; a guest is sent to the login page. */
	readonly protectedPrefixes: readonly string[];
}

/**
 * Answers "is this an auth page / a token link / a signed-in page?" for one app's {@link AuthRouteTable}.
 *
 * **How to use:** `const routes = new AuthRouteClassifier({ authPrefixes, tokenAuthPrefixes, protectedPrefixes });`
 * then `routes.isAuthPath(pathname)` in `proxy.ts` and the client auth wrapper.
 * **Where to use:** once per Next.js app, in its `contexts/identity/lib/routes.ts` (or `lib/auth-routes.ts`); the
 * app re-exports thin functions so call sites keep reading `isWebAuthPath(…)`.
 * **Design:** a small immutable value object (encapsulation: the table is private and frozen at construction);
 * SRP — classification only; OCP — new pages are new table entries.
 */
export class AuthRouteClassifier {
	private readonly _table: AuthRouteTable;

	public constructor(table: AuthRouteTable) {
		this._table = Object.freeze({
			authPrefixes: Object.freeze([...table.authPrefixes]),
			tokenAuthPrefixes: Object.freeze([...table.tokenAuthPrefixes]),
			protectedPrefixes: Object.freeze([...table.protectedPrefixes]),
		});
	}

	/** True when `pathname` is (inside) one of the app's auth pages. */
	public isAuthPath(pathname: string): boolean {
		return AuthRouteClassifier.isWithinAny(pathname, this._table.authPrefixes);
	}

	/** True when `pathname` is an emailed token link or a provider's return (runs even when signed in). */
	public isTokenAuthPath(pathname: string): boolean {
		return AuthRouteClassifier.isWithinAny(pathname, this._table.tokenAuthPrefixes);
	}

	/** True when `pathname` needs a session. */
	public isProtectedPath(pathname: string): boolean {
		return AuthRouteClassifier.isWithinAny(pathname, this._table.protectedPrefixes);
	}

	/** The one matching rule: segment-aware prefix test against any entry. */
	private static isWithinAny(pathname: string, prefixes: readonly string[]): boolean {
		return prefixes.some((prefix) => isPathWithin(pathname, prefix));
	}
}

/** A backslash: browsers treat `\` as `/`, so `/\evil.com` is protocol-relative. */
const BACKSLASH = "\\";
/** Highest C0 control code point (U+001F): the URL parser strips tab / CR / LF, so `/\t/evil.com` becomes `//evil.com`. */
const LAST_C0_CONTROL_CODE_POINT = 0x1f;
/** DEL (U+007F). */
const DELETE_CODE_POINT = 0x7f;
/** A pathname that starts with two slashes is protocol-relative (`//evil.com`). */
const PROTOCOL_RELATIVE_PREFIX = "//";
/**
 * The base a target is parsed against. `.invalid` is reserved (RFC 2606), so it can never be a real host. Which origin
 * it is does not matter: a value that starts with exactly one `/` and holds no backslash or control character is a
 * path-only reference, which the WHATWG URL parser always resolves on the base's own origin — so no origin
 * comparison is needed (it could never fail); only the pathname is judged.
 */
export const REDIRECT_CHECK_BASE_ORIGIN = "https://app.invalid";

/** How one app judges a `?redirect=` target. */
export interface SafeRedirectPolicy {
	/** The section holding the auth pages (`/auth`): never a redirect target, so sign-in cannot loop. */
	readonly authSectionPrefix: string;
	/**
	 * The app's own allow-list on the decoded pathname (Strategy): web allows home and its signed-in pages, merchant
	 * its signed-in pages and the team-invite link, admin every panel page. Omit to allow every non-auth path.
	 */
	readonly isAllowedPath?: (pathname: string) => boolean;
}

function containsUnsafeCharacter(value: string): boolean {
	for (const character of value) {
		const codePoint: number | undefined = character.codePointAt(0);
		if (character === BACKSLASH || codePoint === undefined || codePoint <= LAST_C0_CONTROL_CODE_POINT || codePoint === DELETE_CODE_POINT) {
			return true;
		}
	}
	return false;
}

/** Percent-decodes `value`, or `null` when it is not valid percent-encoding. */
function decodeOrNull(value: string): string | null {
	try {
		return decodeURIComponent(value);
	} catch {
		return null;
	}
}

/**
 * The post-login target for a `?redirect=` value, or `null` when it is not a safe in-app path (open-redirect guard).
 *
 * **What it does:** accepts only a path (exactly one leading `/`) with no backslash or control character, raw or
 * percent-decoded, whose parsed pathname is not protocol-relative, lies outside the auth section
 * (case-insensitively, so `/AUTH/login` cannot loop back into sign-in) and passes the app's allow-list. It returns
 * the NORMALIZED `pathname + search + hash` of the parsed URL — never the raw input — so what the browser follows is
 * exactly what was checked.
 * **How to use:** `resolveSafeRedirect(params.redirect, { authSectionPrefix: "/auth", isAllowedPath }) ?? fallback`.
 * **Where to use:** every place a `?redirect=` value becomes a navigation: the login page (server) and `proxy.ts`
 * (a signed-in visitor on the login page).
 * **Design:** a pure function (no I/O); the app's allow-list is injected (Strategy / DIP), so the security rule is
 * written once and every app gets the strictest version (merchant's was weaker before F-03).
 */
export function resolveSafeRedirect(raw: string, policy: SafeRedirectPolicy): string | null {
	const decoded: string | null = decodeOrNull(raw);
	if (
		decoded === null ||
		!raw.startsWith("/") ||
		raw.startsWith(PROTOCOL_RELATIVE_PREFIX) ||
		decoded.startsWith(PROTOCOL_RELATIVE_PREFIX) ||
		containsUnsafeCharacter(raw) ||
		containsUnsafeCharacter(decoded)
	) {
		return null;
	}
	// Dot segments can still collapse into `//host` (`/.//evil.example`, or `/.%2F/evil.example` once decoded):
	// judge the PARSED pathnames, raw and decoded, not the input text.
	const target = new URL(raw, REDIRECT_CHECK_BASE_ORIGIN);
	const decodedPathname: string = new URL(decoded, REDIRECT_CHECK_BASE_ORIGIN).pathname;
	if (
		target.pathname.startsWith(PROTOCOL_RELATIVE_PREFIX) ||
		decodedPathname.startsWith(PROTOCOL_RELATIVE_PREFIX) ||
		isPathWithin(decodedPathname.toLowerCase(), policy.authSectionPrefix)
	) {
		return null;
	}
	if (policy.isAllowedPath !== undefined && !policy.isAllowedPath(decodedPathname)) {
		return null;
	}
	return `${target.pathname}${target.search}${target.hash}`;
}
