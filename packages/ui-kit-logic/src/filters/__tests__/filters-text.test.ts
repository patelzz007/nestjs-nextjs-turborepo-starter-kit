import { describe, expect, it } from "vitest";

import {
	applyFilterExclusiveSelection,
	createFilterIdFactory,
	FILTER_ROOT_KEY,
	filterCombinatorSlot,
	foldFilterText,
	isSameFilterPath,
	joinFilterPath,
	normalizeFilterQuery,
	parentFilterKey,
	splitFilterPath,
} from "../filters-text";

describe("filter paths", () => {
	it("join into one key and split back, an empty key being the empty path", () => {
		const key = joinFilterPath(["customer", "address", "city"]);

		expect(splitFilterPath(key)).toEqual(["customer", "address", "city"]);
		expect(splitFilterPath("")).toEqual([]);
	});

	it("name a path's parent, the root for a top-level field", () => {
		expect(parentFilterKey(["status"])).toBe(FILTER_ROOT_KEY);
		expect(parentFilterKey([])).toBe(FILTER_ROOT_KEY);
		expect(parentFilterKey(["customer", "city"])).toBe(joinFilterPath(["customer"]));
	});

	it("compare segment by segment", () => {
		expect(isSameFilterPath(["a", "b"], ["a", "b"])).toBe(true);
		expect(isSameFilterPath(["a", "b"], ["a", "c"])).toBe(false);
		expect(isSameFilterPath(["a"], ["a", "b"])).toBe(false);
	});
});

describe("filterCombinatorSlot", () => {
	it("says where first, toggles on the second row and echoes after", () => {
		expect([0, 1, 2, 3].map(filterCombinatorSlot)).toEqual(["where", "toggle", "echo", "echo"]);
	});
});

describe("search text", () => {
	it("folds case the reader's way and trims a query", () => {
		expect(foldFilterText("İSTANBUL")).toBe("İSTANBUL".toLocaleLowerCase());
		expect(normalizeFilterQuery("  Open Orders ")).toBe("open orders");
	});
});

describe("applyFilterExclusiveSelection", () => {
	const isNone = (value: string): boolean => value === "none";

	it("keeps a removal as it is", () => {
		const next = ["a"];
		expect(applyFilterExclusiveSelection(next, ["a", "b"], isNone)).toBe(next);
	});

	it("makes an arriving exclusive pick the only one, and drops it when an ordinary pick arrives", () => {
		expect(applyFilterExclusiveSelection(["a", "none"], ["a"], isNone)).toEqual(["none"]);
		expect(applyFilterExclusiveSelection(["none", "b"], ["none"], isNone)).toEqual(["b"]);
	});

	it("returns the selection itself when an ordinary pick changes nothing else", () => {
		const next = ["a", "b"];
		expect(applyFilterExclusiveSelection(next, ["a"], isNone)).toBe(next);
	});
});

describe("createFilterIdFactory", () => {
	it("counts up from its seed, the same on every run", () => {
		const nextId = createFilterIdFactory("rule-");

		expect([nextId(), nextId(), nextId()]).toEqual(["rule-1", "rule-2", "rule-3"]);
		expect(createFilterIdFactory("rule-")()).toBe("rule-1");
	});
});
