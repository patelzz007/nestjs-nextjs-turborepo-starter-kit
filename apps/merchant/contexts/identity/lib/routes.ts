/**
 * Route classification shared by `proxy.ts`, the login page and the client session provider — the single source for
 * which merchant paths are protected, auth, or token links. Every check is segment-aware (`/account` never matches
 * `/accounts`).
 *
 * The rules live once in `@workspace/client/lib/navigation/auth-routes` (plan item F-03); this file supplies the
 * merchant console's route TABLE and redirect ALLOW-LIST. F-03 also gave merchant the strict open-redirect check the
 * admin panel had (control characters, encoded slashes, dot segments, auth pages) — before, it only refused `//host`
 * and `/\host`.
 * Design: OCP — pages are table entries; DIP — the console depends on the shared rule, not a copy; Strategy — the
 * allow-list is the predicate handed to `resolveSafeRedirect`.
 */
import { AuthRouteClassifier, resolveSafeRedirect } from "@workspace/client/lib/navigation/auth-routes";

import { isPathWithin, TENANT_SCOPE_PREFIX, ROUTES, type AppPath } from "@/lib/routes";

/** The section every sign-in page lives under; never a post-login target, so sign-in cannot loop. */
const MERCHANT_AUTH_SECTION_PREFIX = "/auth";

/**
 * Pages rendered outside the authenticated shell (sign-in, invite and
 * verification links). The proxy treats them as auth routes and the client
 * skips session revalidation on them.
 */
export const MERCHANT_AUTH_ROUTE_PREFIXES: readonly AppPath[] = [
	ROUTES.auth.login,
	ROUTES.auth.verifyEmail,
	ROUTES.auth.forgotPassword,
	ROUTES.auth.resetPassword,
	ROUTES.auth.magicLink,
	ROUTES.auth.socialCallback,
	ROUTES.onboarding,
	ROUTES.teamInvite,
];

/**
 * One-shot token links (`?token=`, or a provider's `?state=&code=`). They must run even when a merchant session
 * cookie is already set: the proxy neither bounces a signed-in visitor away nor refreshes the session on them (the
 * token action handles its own session). A provider linked from the account settings comes back to the social
 * callback signed in.
 */
export const MERCHANT_TOKEN_AUTH_ROUTE_PREFIXES: readonly AppPath[] = [
	ROUTES.auth.verifyEmail,
	ROUTES.auth.resetPassword,
	ROUTES.auth.magicLink,
	ROUTES.auth.socialCallback,
	ROUTES.onboarding,
	ROUTES.teamInvite,
];

/**
 * The signed-in surface: the post-login entry `/`, the personal-account entry
 * `/account`, and everything tenant-scoped under `/t`.
 */
export const MERCHANT_PROTECTED_ROUTE_PREFIXES: readonly AppPath[] = [ROUTES.home, ROUTES.account, TENANT_SCOPE_PREFIX];

const MERCHANT_ROUTES = new AuthRouteClassifier({
	authPrefixes: MERCHANT_AUTH_ROUTE_PREFIXES,
	tokenAuthPrefixes: MERCHANT_TOKEN_AUTH_ROUTE_PREFIXES,
	protectedPrefixes: MERCHANT_PROTECTED_ROUTE_PREFIXES,
});

export function isMerchantAuthPath(pathname: string): boolean {
	return MERCHANT_ROUTES.isAuthPath(pathname);
}

export function isMerchantTokenAuthPath(pathname: string): boolean {
	return MERCHANT_ROUTES.isTokenAuthPath(pathname);
}

export function isMerchantProtectedPath(pathname: string): boolean {
	return MERCHANT_ROUTES.isProtectedPath(pathname);
}

/** The console's allow-list: a signed-in page, or a team-invite link (an invitee signs in, then accepts). */
function isMerchantPostLoginPath(pathname: string): boolean {
	return isPathWithin(pathname, ROUTES.teamInvite) || isMerchantProtectedPath(pathname);
}

/**
 * Where a freshly signed-in merchant goes for a `?redirect=` value: the normalized target when it is a signed-in page
 * or a team-invite link and passes the shared strict open-redirect rule — else `fallback`.
 *
 * **How to use:** `resolveMerchantPostLoginRedirect(params.redirect, ROUTES.home)`.
 * **Where to use:** the login page and `proxy.ts` (a signed-in visitor on `/auth/login`) — one rule for both.
 */
export function resolveMerchantPostLoginRedirect(redirect: string | null | undefined, fallback: string): string {
	if (redirect === null || redirect === undefined) {
		return fallback;
	}
	return resolveSafeRedirect(redirect, { authSectionPrefix: MERCHANT_AUTH_SECTION_PREFIX, isAllowedPath: isMerchantPostLoginPath }) ?? fallback;
}
