/**
 * Route classification shared by `proxy.ts`, the login page and the client auth wrapper. All checks are segment-aware.
 *
 * The rules live once in `@workspace/client/lib/navigation/auth-routes` (plan item F-03); this file supplies the
 * member site's route TABLE and redirect ALLOW-LIST and names the web functions.
 * Design: OCP — pages are table entries; DIP — the site depends on the shared rule, not a copy; Strategy — the
 * allow-list is the predicate handed to `resolveSafeRedirect`.
 */

import { AuthRouteClassifier, resolveSafeRedirect } from "@workspace/client/lib/navigation/auth-routes";

import { ROUTE_PREFIXES, ROUTES } from "@/lib/routes";

/** Signed-in areas — login required. Everything else outside `/auth` is guest-browsable. */
const WEB_PROTECTED_ROUTE_PREFIXES: readonly string[] = [ROUTES.hello, ROUTE_PREFIXES.dashboard];

const WEB_AUTH_ROUTE_PREFIXES: readonly string[] = [
	ROUTES.auth.login,
	ROUTES.auth.signup,
	ROUTES.auth.forgotPassword,
	ROUTES.auth.resetPassword,
	ROUTES.auth.verifyEmail,
	ROUTES.auth.magicLink,
	ROUTES.auth.socialCallback,
];

/**
 * Token-based auth pages that must run even when the user already has a session
 * (e.g. after signup/login, the verify-email link must not be bounced away; a magic
 * link opened in a browser already signed in to another account still signs in;
 * a provider linked from the security settings comes back to the social callback).
 */
const WEB_TOKEN_AUTH_ROUTE_PREFIXES: readonly string[] = [ROUTES.auth.verifyEmail, ROUTES.auth.resetPassword, ROUTES.auth.magicLink, ROUTES.auth.socialCallback];

const WEB_ROUTES = new AuthRouteClassifier({
	authPrefixes: WEB_AUTH_ROUTE_PREFIXES,
	tokenAuthPrefixes: WEB_TOKEN_AUTH_ROUTE_PREFIXES,
	protectedPrefixes: WEB_PROTECTED_ROUTE_PREFIXES,
});

export function isWebProtectedPath(pathname: string): boolean {
	return WEB_ROUTES.isProtectedPath(pathname);
}

export function isWebAuthPath(pathname: string): boolean {
	return WEB_ROUTES.isAuthPath(pathname);
}

export function isWebTokenAuthPath(pathname: string): boolean {
	return WEB_ROUTES.isTokenAuthPath(pathname);
}

/** Guest browsing — 401s should clear state but not navigate to login. */
export function isWebGuestBrowsablePath(pathname: string): boolean {
	return !isWebProtectedPath(pathname) && !isWebAuthPath(pathname);
}

/** The member site's allow-list: the home page or a signed-in page. */
function isWebPostLoginPath(pathname: string): boolean {
	return pathname === ROUTES.home || isWebProtectedPath(pathname);
}

/**
 * Where a freshly signed-in member goes for a `?redirect=` value: the normalized target when it is the home page or a
 * signed-in page and passes the shared strict open-redirect rule (no other origin, no `//host` / `/\host`, no control
 * characters, no auth page) — else `fallback`.
 *
 * **How to use:** `resolveWebPostLoginRedirect(params.redirect, ROUTES.dashboard.browse)`.
 * **Where to use:** the login page (after sign-in) and `proxy.ts` (a signed-in visitor on `/auth/login`) — one rule.
 */
export function resolveWebPostLoginRedirect(redirect: string | null | undefined, fallback: string): string {
	if (redirect === null || redirect === undefined) {
		return fallback;
	}
	return resolveSafeRedirect(redirect, { authSectionPrefix: ROUTE_PREFIXES.auth, isAllowedPath: isWebPostLoginPath }) ?? fallback;
}
