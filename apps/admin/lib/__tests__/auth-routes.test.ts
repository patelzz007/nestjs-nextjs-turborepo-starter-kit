import { describe, expect, it } from "vitest";

import { isAdminAuthPath, isAdminTokenAuthPath, resolveAdminRedirectTarget, resolveSafeAdminRedirect } from "@/lib/auth-routes";

// The open-redirect vectors themselves are pinned once, in @workspace/client's `auth-routes.test.ts` (F-03). These
// specs prove the admin panel's WIRING: its route table and its policy (every panel page outside `/auth`).

describe("isAdminAuthPath", () => {
	it("matches every admin auth page", () => {
		for (const pathname of ["/auth/login", "/auth/forgot-password", "/auth/reset-password", "/auth/verify-email", "/auth/magic-link"]) {
			expect(isAdminAuthPath(pathname), pathname).toBe(true);
		}
	});

	it("is segment-aware and leaves panel pages alone", () => {
		expect(isAdminAuthPath("/auth/loginx")).toBe(false);
		expect(isAdminAuthPath("/account")).toBe(false);
		expect(isAdminAuthPath("/")).toBe(false);
	});
});

describe("isAdminTokenAuthPath", () => {
	it("is true only for emailed token links", () => {
		expect(isAdminTokenAuthPath("/auth/verify-email")).toBe(true);
		expect(isAdminTokenAuthPath("/auth/reset-password")).toBe(true);
		expect(isAdminTokenAuthPath("/auth/login")).toBe(false);
	});
});

describe("resolveSafeAdminRedirect", () => {
	it("accepts every panel page, normalized", () => {
		expect(resolveSafeAdminRedirect("/")).toBe("/");
		expect(resolveSafeAdminRedirect("/merchants/verification?tenantId=org_1")).toBe("/merchants/verification?tenantId=org_1");
		expect(resolveSafeAdminRedirect("/users/./../merchants#top")).toBe("/merchants#top");
	});

	it("refuses other origins, the auth section and smuggled characters", () => {
		for (const raw of ["//evil.com", "https://evil.com", "/\\evil.com", "/%0D%0A/evil.com", "/AUTH/login", "/users/../auth/login"]) {
			expect(resolveSafeAdminRedirect(raw), raw).toBeNull();
		}
	});
});

describe("resolveAdminRedirectTarget", () => {
	it("falls back to the panel home for a missing or unsafe value", () => {
		expect(resolveAdminRedirectTarget(undefined)).toBe("/");
		expect(resolveAdminRedirectTarget(null)).toBe("/");
		expect(resolveAdminRedirectTarget("/%5Cevil.com")).toBe("/");
	});

	it("passes a safe value through normalized", () => {
		expect(resolveAdminRedirectTarget("/users?page=2")).toBe("/users?page=2");
	});
});
