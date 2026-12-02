import { describe, expect, it } from "vitest";

import { SHOWCASE_FEATURE_INDEX } from "@/components/component-showcase/generated/feature-index";
import { MissingShowcaseFeaturesError } from "@/components/component-showcase/showcase-errors";
import { showcaseFeaturesOf } from "@/components/component-showcase/showcase-feature-lookup";

describe("showcaseFeaturesOf", () => {
	it("gives a catalog component's generated features", () => {
		expect(showcaseFeaturesOf("kbd")).toBe(SHOWCASE_FEATURE_INDEX.get("kbd"));
	});

	it("fails loudly for a slug with no generated features", () => {
		expect(() => showcaseFeaturesOf("not-a-component")).toThrow(MissingShowcaseFeaturesError);
	});
});
