import { describe, expect, it } from "vitest";

import { isWebAuthPath, isWebGuestBrowsablePath, isWebProtectedPath, isWebTokenAuthPath, resolveWebPostLoginRedirect } from "@/contexts/identity/lib/routes";
import { ROUTES } from "@/lib/routes";

// The open-redirect vectors are pinned once in @workspace/client's `auth-routes.test.ts` (F-03); these specs prove the
// member site's wiring: its route table and its allow-list (home + signed-in pages).

const FALLBACK = ROUTES.dashboard.browse;

describe("web route classification", () => {
	it("tells auth, token, signed-in and guest pages apart", () => {
		expect(isWebAuthPath(ROUTES.auth.signup)).toBe(true);
		expect(isWebTokenAuthPath(ROUTES.auth.verifyEmail)).toBe(true);
		expect(isWebTokenAuthPath(ROUTES.auth.login)).toBe(false);
		expect(isWebProtectedPath(ROUTES.dashboard.wallet)).toBe(true);
		expect(isWebGuestBrowsablePath("/rewards/abc")).toBe(true);
		expect(isWebGuestBrowsablePath(ROUTES.auth.login)).toBe(false);
		expect(isWebGuestBrowsablePath(ROUTES.hello)).toBe(false);
	});
});

describe("resolveWebPostLoginRedirect", () => {
	it.each([ROUTES.home, ROUTES.dashboard.browse, ROUTES.dashboard.account, `${ROUTES.dashboard.browse}?category=cafe`, ROUTES.hello])(
		"sends a member back to %s",
		(redirect: string) => {
			expect(resolveWebPostLoginRedirect(redirect, FALLBACK)).toBe(redirect);
		},
	);

	it.each([
		["another origin", "https://evil.example/dashboard"],
		["a protocol-relative URL", "//evil.example/dashboard"],
		["a backslash protocol-relative URL", "/\\evil.example/dashboard"],
		["a control character the URL parser strips (stricter since F-03)", "/%09/evil.example"],
		["a relative path", "dashboard/account"],
		["a guest page that needs no sign-in", "/rewards/abc"],
		["the login page itself", ROUTES.auth.login],
		["a prefix lookalike", "/dashboardx"],
	])("refuses %s", (_label: string, redirect: string) => {
		expect(resolveWebPostLoginRedirect(redirect, FALLBACK)).toBe(FALLBACK);
	});

	it("falls back when there is no redirect", () => {
		expect(resolveWebPostLoginRedirect(null, FALLBACK)).toBe(FALLBACK);
		expect(resolveWebPostLoginRedirect(undefined, FALLBACK)).toBe(FALLBACK);
	});
});
