import { describe, expect, it } from "vitest";
import { z } from "zod";

import { clientInfoOf, deviceLabel } from "../client-info";
import { ClientTypeResolver } from "../client-type";
import { carriesExplicitCredential, firstHeaderValue, readBearerToken, requestOrigin } from "../credentials";
import { RouteAllowlist } from "../route-allowlist";

describe("credential readers", () => {
	it("reads the first non-empty value of a header, never a repeat standing in for an empty first one", () => {
		expect(firstHeaderValue("a")).toBe("a");
		expect(firstHeaderValue(["b", "c"])).toBe("b");
		expect(firstHeaderValue(["", "c"])).toBeUndefined();
		expect(firstHeaderValue(undefined)).toBeUndefined();
	});

	it("reads a Bearer token, treating a blank one as none", () => {
		expect(readBearerToken("Bearer abc ")).toBe("abc");
		expect(readBearerToken("Bearer  ")).toBeUndefined();
		expect(readBearerToken("Basic abc")).toBeUndefined();
		expect(readBearerToken(undefined)).toBeUndefined();
	});

	it("recognises an explicit credential: a Bearer header in any case, or the API key header", () => {
		expect(carriesExplicitCredential({ headers: { authorization: "bearer x" } }, "X-API-Key")).toBe(true);
		expect(carriesExplicitCredential({ headers: { "x-api-key": "k" } }, "X-API-Key")).toBe(true);
		expect(carriesExplicitCredential({ headers: { authorization: "Basic x" } }, "X-API-Key")).toBe(false);
		expect(carriesExplicitCredential({ headers: {} }, "X-API-Key")).toBe(false);
	});

	it("reads the origin from Origin, else from a Referer URL", () => {
		expect(requestOrigin({ headers: { origin: "https://a.test", referer: "https://b.test/x" } })).toBe("https://a.test");
		expect(requestOrigin({ headers: { referer: "https://b.test/page?q=1" } })).toBe("https://b.test");
		expect(requestOrigin({ headers: { referer: "not a url" } })).toBeUndefined();
		expect(requestOrigin({ headers: {} })).toBeUndefined();
	});
});

describe("ClientTypeResolver", () => {
	const resolver = new ClientTypeResolver({
		schema: z.enum(["web", "admin", "mobile"]),
		header: "X-Client-Type",
		queryParam: "client_type",
		fallback: "web",
		browserTypes: ["web", "admin"],
	});

	it("takes the header first, then the query parameter, then the fallback for absent or unknown values", () => {
		expect(resolver.resolve({ headers: { "x-client-type": "admin" }, query: { client_type: "mobile" } })).toBe("admin");
		expect(resolver.resolve({ headers: {}, query: { client_type: ["mobile", "web"] } })).toBe("mobile");
		expect(resolver.resolve({ headers: { "x-client-type": "Mobile" }, query: undefined })).toBe("web");
		expect(resolver.resolve({ headers: {}, query: { client_type: 5 } })).toBe("web");
	});

	it("tells browser client types (ambient cookies) from native ones", () => {
		expect(resolver.usesBrowserCredentials("admin")).toBe(true);
		expect(resolver.usesBrowserCredentials("mobile")).toBe(false);
	});
});

describe("RouteAllowlist", () => {
	const allowlist = new RouteAllowlist(
		[{ method: "GET", pathSuffix: "/auth/me" }],
		[(method: string, template: string): boolean => method === "GET" && /\/files\/:[A-Za-z]+$/u.test(template)],
	);

	it("allows a listed method and template suffix, in any method case, and a predicate's routes", () => {
		expect(allowlist.allows("get", "/api/v1/auth/me")).toBe(true);
		expect(allowlist.allows("GET", "/api/v1/files/:id")).toBe(true);
		expect(allowlist.allows("POST", "/api/v1/auth/me")).toBe(false);
	});

	it("never allows a request that matched no route", () => {
		expect(allowlist.allows("GET", undefined)).toBe(false);
		expect(new RouteAllowlist([]).allows("GET", "/x")).toBe(false);
	});
});

describe("client info", () => {
	it("records the IP and the User-Agent, or null without one", () => {
		expect(clientInfoOf({ ip: "203.0.113.1", headers: { "user-agent": "Firefox" } })).toEqual({ ipAddress: "203.0.113.1", userAgent: "Firefox" });
		expect(clientInfoOf({ ip: "203.0.113.1", headers: {} })).toEqual({ ipAddress: "203.0.113.1", userAgent: null });
	});

	it("labels a device with what is known of its browser and OS", () => {
		expect(deviceLabel("Firefox", "macOS")).toBe("Firefox on macOS");
		expect(deviceLabel("Firefox", null)).toBe("Firefox");
		expect(deviceLabel(null, "iOS")).toBe("iOS");
		expect(deviceLabel(null, null)).toBeNull();
	});
});
