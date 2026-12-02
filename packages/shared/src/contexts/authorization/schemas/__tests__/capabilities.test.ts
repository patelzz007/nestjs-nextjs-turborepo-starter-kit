import { describe, expect, it } from "vitest";

import { CapabilitySlugSchema, hasCapability, parseCapabilitySlugs, toPlatformCapabilitySlug, withCapabilityToggled } from "../capabilities";

const READ = CapabilitySlugSchema.parse("platform:user.read");
const CREATE = CapabilitySlugSchema.parse("platform:user.create");
const CLAIM = CapabilitySlugSchema.parse("rewards:claim");

describe("capability slugs", () => {
	it("derives a platform slug from an action and a resource", () => {
		expect(toPlatformCapabilitySlug("READ", "USER")).toBe(READ);
	});

	it("keeps the valid slugs of an untrusted list, dropping the rest", () => {
		expect(parseCapabilitySlugs(["platform:user.read", "not a slug!", "rewards:claim"])).toStrictEqual([READ, CLAIM]);
	});

	it("says whether a set holds a slug", () => {
		expect(hasCapability([READ, CLAIM], CLAIM)).toBe(true);
		expect(hasCapability([READ], CREATE)).toBe(false);
	});

	it("turns one slug on or off, keeping the catalog's order", () => {
		const catalog = [READ, CREATE, CLAIM];
		expect(withCapabilityToggled(catalog, [CLAIM], READ, true)).toStrictEqual([READ, CLAIM]);
		expect(withCapabilityToggled(catalog, [READ, CLAIM], READ, false)).toStrictEqual([CLAIM]);
	});
});
