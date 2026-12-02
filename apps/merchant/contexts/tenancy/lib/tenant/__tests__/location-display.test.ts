import { describe, expect, it } from "vitest";

import { resolveLocationShortLabel } from "@/contexts/tenancy/lib/tenant/location-display";

describe("resolveLocationShortLabel", () => {
	it("drops the store's own name in front of the location", () => {
		expect(resolveLocationShortLabel({ name: "Acme Coffee — Bangsar", code: "acme-bangsar" })).toBe("Bangsar");
	});

	it("words the code when the name has no part after the separator", () => {
		expect(resolveLocationShortLabel({ name: "Acme Coffee — ", code: "acme--bangsar" })).toBe("Acme Bangsar");
	});

	it("words the code when the name has no separator at all", () => {
		expect(resolveLocationShortLabel({ name: "Bangsar", code: "kl-bangsar" })).toBe("Kl Bangsar");
	});
});
