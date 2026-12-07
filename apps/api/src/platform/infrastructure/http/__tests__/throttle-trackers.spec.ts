import { describe, expect, it } from "vitest";

import { clientIpThrottleTracker, hasAuthenticatedPrincipal, principalThrottleTracker } from "../throttle-trackers";

describe("principalThrottleTracker", () => {
	it("keys an authenticated user, then an API key, then the trusted client IP", () => {
		expect(principalThrottleTracker({ ip: "198.51.100.8", user: { id: "user-1", sub: "user-1" } })).toBe("user:user-1");
		expect(principalThrottleTracker({ ip: "198.51.100.8", user: { sub: "user-2" } })).toBe("user:user-2");
		expect(principalThrottleTracker({ ip: "198.51.100.8", apiKeyAuth: { apiKeyId: "key-1" } })).toBe("key:key-1");
		expect(principalThrottleTracker({ ip: "198.51.100.8", headers: { "x-forwarded-for": "9.9.9.9" } })).toBe("198.51.100.8");
		expect(principalThrottleTracker({})).toBe("unknown");
	});
});

describe("clientIpThrottleTracker", () => {
	it("keys on the client IP even when a user or API key is present", () => {
		expect(clientIpThrottleTracker({ ip: "198.51.100.8", user: { id: "user-1", sub: "user-1" } })).toBe("198.51.100.8");
		expect(clientIpThrottleTracker({ ip: "198.51.100.8", apiKeyAuth: { apiKeyId: "key-1" } })).toBe("198.51.100.8");
	});

	it("never reads a forwarding header, normalizes IPv4-mapped addresses and falls back to unknown", () => {
		expect(clientIpThrottleTracker({ ip: "203.0.113.9", headers: { "cf-connecting-ip": "1.1.1.1", "x-forwarded-for": "2.2.2.2" } })).toBe("203.0.113.9");
		expect(clientIpThrottleTracker({ ip: "::ffff:127.0.0.1" })).toBe("127.0.0.1");
		expect(clientIpThrottleTracker({ headers: {} })).toBe("unknown");
	});
});

describe("hasAuthenticatedPrincipal", () => {
	it("is true for a user (by id or sub) or an API key, and false for an anonymous request", () => {
		expect(hasAuthenticatedPrincipal({ user: { id: "user-1" } })).toBe(true);
		expect(hasAuthenticatedPrincipal({ user: { sub: "user-2" } })).toBe(true);
		expect(hasAuthenticatedPrincipal({ apiKeyAuth: { apiKeyId: "key-1" } })).toBe(true);
		expect(hasAuthenticatedPrincipal({ ip: "198.51.100.8" })).toBe(false);
	});
});
