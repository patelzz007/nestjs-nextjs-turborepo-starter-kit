import { describe, expect, it } from "vitest";

import { attributesRead, type ConditionWalk } from "../attributes-read";

interface Condition {
	readonly attribute: "COUNTRY" | "BETA" | "GROUP" | "PLAN";
	nested: Condition[];
}

const WALK: ConditionWalk<Condition, Condition["attribute"]> = {
	attributeOf: (condition: Condition): Condition["attribute"] => condition.attribute,
	nestedConditionsOf: (condition: Condition): readonly Condition[] => condition.nested,
};

describe("attributesRead", () => {
	it("collects every attribute of every list, opening nested conditions", () => {
		const group: Condition = { attribute: "GROUP", nested: [{ attribute: "PLAN", nested: [] }] };

		expect(attributesRead([[{ attribute: "COUNTRY", nested: [] }], [group]], WALK)).toEqual(new Set(["COUNTRY", "GROUP", "PLAN"]));
		expect(attributesRead([], WALK)).toEqual(new Set());
	});

	it("opens a condition that nests itself only once", () => {
		const loop: Condition = { attribute: "GROUP", nested: [] };
		loop.nested.push(loop, { attribute: "BETA", nested: [] });

		expect(attributesRead([[loop]], WALK)).toEqual(new Set(["GROUP", "BETA"]));
	});
});
