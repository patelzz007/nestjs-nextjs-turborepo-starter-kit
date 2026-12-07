import { describe, expect, it } from "vitest";

import { AuthRouteClassifier, REDIRECT_CHECK_BASE_ORIGIN, resolveSafeRedirect, type SafeRedirectPolicy } from "../auth-routes";

const POLICY: SafeRedirectPolicy = { authSectionPrefix: "/auth" };

describe("AuthRouteClassifier", () => {
	const routes = new AuthRouteClassifier({
		authPrefixes: ["/auth/login", "/auth/verify-email", "/invite"],
		tokenAuthPrefixes: ["/auth/verify-email", "/invite"],
		protectedPrefixes: ["/", "/dashboard"],
	});

	it("classifies auth pages segment-aware", () => {
		expect(routes.isAuthPath("/auth/login")).toBe(true);
		expect(routes.isAuthPath("/auth/login?redirect=/x")).toBe(true);
		expect(routes.isAuthPath("/auth/loginx")).toBe(false);
		expect(routes.isAuthPath("/invite/abc")).toBe(true);
	});

	it("classifies token links", () => {
		expect(routes.isTokenAuthPath("/auth/verify-email")).toBe(true);
		expect(routes.isTokenAuthPath("/auth/login")).toBe(false);
	});

	it("classifies signed-in pages; `/` matches only itself", () => {
		expect(routes.isProtectedPath("/")).toBe(true);
		expect(routes.isProtectedPath("/dashboard/wallet")).toBe(true);
		expect(routes.isProtectedPath("/browse")).toBe(false);
	});

	it("keeps its own copy of the table, so a later change to the caller's arrays has no effect", () => {
		const authPrefixes = ["/auth/login"];
		const copy = new AuthRouteClassifier({ authPrefixes, tokenAuthPrefixes: [], protectedPrefixes: [] });
		authPrefixes.push("/sneaked-in");
		expect(copy.isAuthPath("/sneaked-in")).toBe(false);
	});
});

describe("resolveSafeRedirect", () => {
	it("accepts in-app paths and returns them normalized", () => {
		expect(resolveSafeRedirect("/", POLICY)).toBe("/");
		expect(resolveSafeRedirect("/merchants/verification?tenantId=org_1", POLICY)).toBe("/merchants/verification?tenantId=org_1");
		expect(resolveSafeRedirect("/authors", POLICY)).toBe("/authors");
		expect(resolveSafeRedirect("/users/./../merchants#top", POLICY)).toBe("/merchants#top");
		expect(resolveSafeRedirect("/.//evil.example/x", POLICY)).toBeNull();
	});

	it("rejects absolute and protocol-relative URLs", () => {
		for (const raw of ["//evil.com", "https://evil.com", "http://localhost:3001/users", "javascript:alert(1)"]) {
			expect(resolveSafeRedirect(raw, POLICY), raw).toBeNull();
		}
	});

	it("rejects a backslash, raw or percent-encoded", () => {
		for (const raw of ["/\\evil.com", "/%5Cevil.com", "/%5cevil.com", "/\\/evil.com"]) {
			expect(resolveSafeRedirect(raw, POLICY), raw).toBeNull();
		}
	});

	it("rejects control characters the URL parser strips, raw or percent-encoded, and DEL", () => {
		for (const raw of ["/\t/evil.com", "/%09/evil.com", "/\n/evil.com", "/%0D%0A/evil.com", "/%00", "/a\u007F"]) {
			expect(resolveSafeRedirect(raw, POLICY), raw).toBeNull();
		}
	});

	it("rejects an encoded double slash and malformed percent-encoding", () => {
		expect(resolveSafeRedirect("/%2F/evil.com", POLICY)).toBeNull();
		expect(resolveSafeRedirect("/%E0%A4%A", POLICY)).toBeNull();
	});

	it("rejects dot segments that collapse into a protocol-relative path only once decoded", () => {
		expect(resolveSafeRedirect("/.%2F/evil.com", POLICY)).toBeNull();
	});

	it("judges a double-encoded value by one decoding, like the browser's single navigation", () => {
		expect(resolveSafeRedirect("/%2561uth/login", POLICY)).toBe("/%2561uth/login");
	});

	it("rejects the auth section case-insensitively, including encoded spellings", () => {
		for (const raw of ["/auth/login", "/auth", "/AUTH/login", "/Auth/Reset-Password", "/%61uth/login", "/users/../auth/login"]) {
			expect(resolveSafeRedirect(raw, POLICY), raw).toBeNull();
		}
	});

	it("applies the app's allow-list to the decoded pathname", () => {
		const onlyDashboard: SafeRedirectPolicy = { authSectionPrefix: "/auth", isAllowedPath: (pathname) => pathname.startsWith("/dashboard") };
		expect(resolveSafeRedirect("/dashboard/wallet?tab=2", onlyDashboard)).toBe("/dashboard/wallet?tab=2");
		expect(resolveSafeRedirect("/browse", onlyDashboard)).toBeNull();
	});

	it("parses against a reserved origin that can never be a real host", () => {
		expect(new URL(REDIRECT_CHECK_BASE_ORIGIN).hostname.endsWith(".invalid")).toBe(true);
	});
});
