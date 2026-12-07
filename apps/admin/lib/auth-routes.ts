/**
 * Route helpers shared by `proxy.ts`, the login page, and the client auth wrapper.
 *
 * The rules live once in `@workspace/client/lib/navigation/auth-routes` (plan item F-03); this file only supplies the
 * admin panel's route TABLE (data) and names the admin functions, so call sites read `isAdminAuthPath(…)`.
 * Design: OCP — a new auth page is a new table entry; DIP — the app depends on the shared rule, not a copy of it.
 */

import { AuthRouteClassifier, resolveSafeRedirect } from "@workspace/client/lib/navigation/auth-routes";

import { AUTH_SECTION_PREFIX, ROUTES } from "@/lib/routes";

/** The admin auth pages — open to unauthenticated visitors. Every entry has a page under `app/auth`. */
export const ADMIN_AUTH_ROUTE_PREFIXES: readonly string[] = [
	ROUTES.auth.login,
	ROUTES.auth.forgotPassword,
	ROUTES.auth.resetPassword,
	ROUTES.auth.verifyEmail,
	ROUTES.auth.magicLink,
	ROUTES.auth.socialCallback,
];

/**
 * Token links (emailed by the API, or a provider's return) must run even when an admin session cookie is already set —
 * a provider linked from the security settings comes back to the social callback.
 */
export const ADMIN_TOKEN_AUTH_ROUTE_PREFIXES: readonly string[] = [ROUTES.auth.verifyEmail, ROUTES.auth.resetPassword, ROUTES.auth.magicLink, ROUTES.auth.socialCallback];

/** The admin panel's classifier: every page outside the auth section needs a session. */
const ADMIN_ROUTES = new AuthRouteClassifier({
	authPrefixes: ADMIN_AUTH_ROUTE_PREFIXES,
	tokenAuthPrefixes: ADMIN_TOKEN_AUTH_ROUTE_PREFIXES,
	protectedPrefixes: [],
});

/** True for an admin auth page (segment-aware: `/auth/login` matches, `/auth/loginx` does not). */
export function isAdminAuthPath(pathname: string): boolean {
	return ADMIN_ROUTES.isAuthPath(pathname);
}

/** True for an emailed token link (verify email, reset password, magic link) or a provider's return. */
export function isAdminTokenAuthPath(pathname: string): boolean {
	return ADMIN_ROUTES.isTokenAuthPath(pathname);
}

/**
 * The post-login target for a `?redirect=` value, or `null` when it is not a safe in-app path: any panel page
 * outside the auth section, checked by the shared strict rule (`resolveSafeRedirect`) and returned normalized.
 *
 * **Where to use:** the login page and `proxy.ts`, through {@link resolveAdminRedirectTarget}.
 */
export function resolveSafeAdminRedirect(raw: string): string | null {
	return resolveSafeRedirect(raw, { authSectionPrefix: AUTH_SECTION_PREFIX });
}

/** {@link resolveSafeAdminRedirect}, falling back to the panel home for a missing or unsafe value. */
export function resolveAdminRedirectTarget(raw: string | null | undefined): string {
	if (raw === null || raw === undefined) {
		return ROUTES.home;
	}
	return resolveSafeAdminRedirect(raw) ?? ROUTES.home;
}
