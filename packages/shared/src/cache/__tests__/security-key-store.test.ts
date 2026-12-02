import { describe, expect, it } from "vitest";

import { SecurityKeyStore } from "../security-key-store";

describe("SecurityKeyStore", () => {
	it("tracks keys until expiry and sweeps stale entries", () => {
		const store = new SecurityKeyStore<string>({ maxKeys: 5 });
		expect(store.reserveKey("a", 100, 0)).toBe(true);
		expect(store.has("a", 50)).toBe(true);
		expect(store.has("a", 150)).toBe(false);
		expect(store.has("never-reserved")).toBe(false);
		expect(store.sweepExpired(150)).toBe(0);
	});

	it("rejects new keys at capacity without evicting active windows", () => {
		const store = new SecurityKeyStore<string>({ maxKeys: 1 });
		expect(store.reserveKey("attacker", 10_000, 0)).toBe(true);
		expect(store.reserveKey("victim", 10_000, 0)).toBe(false);
		expect(store.has("attacker", 0)).toBe(true);
	});

	it("touches, deletes and clears keys, sweeping the expired ones and reporting its size", () => {
		const store = new SecurityKeyStore<string>({ maxKeys: 3 });
		store.touchKey("a", 100);
		store.touchKey("b", Number.MAX_SAFE_INTEGER);
		store.touchKey("c", 300);

		expect(store.getDiagnostics()).toStrictEqual({ keys: 3, maxKeys: 3 });
		expect(store.sweepExpired(200)).toBe(1);
		expect(store.has("b")).toBe(true);
		expect(store.delete("c")).toBe(true);
		expect(store.delete("c")).toBe(false);
		expect(store.size).toBe(1);
		store.clear();
		expect(store.size).toBe(0);
		expect(store.reserveKey("d", Number.MAX_SAFE_INTEGER)).toBe(true);
	});

	it("allows refreshing an existing key even when at capacity", () => {
		const store = new SecurityKeyStore<string>({ maxKeys: 1 });
		expect(store.reserveKey("user", 100, 0)).toBe(true);
		expect(store.reserveKey("user", 200, 50)).toBe(true);
		expect(store.has("user", 150)).toBe(true);
	});
});
