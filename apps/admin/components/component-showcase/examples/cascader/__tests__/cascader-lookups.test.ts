import { describe, expect, it } from "vitest";

import { accountOf } from "@/components/component-showcase/examples/cascader/cascader-20";
import { labelOf } from "@/components/component-showcase/examples/cascader/cascader-9";

describe("cascader-20 accountOf", (): void => {
	it("reads the account from the first segment of a value", (): void => {
		expect(accountOf("travel.flights")).toBe("travel");
	});

	it("gives null for a value outside every account", (): void => {
		expect(accountOf("no-such-account.thing")).toBeNull();
	});
});

describe("cascader-9 labelOf", (): void => {
	it("names a known node by its label", (): void => {
		expect(labelOf("food.mains")).toBe("Mains");
	});

	it("falls back to the raw value for a node the menu does not hold", (): void => {
		expect(labelOf("no-such-node")).toBe("no-such-node");
	});
});
