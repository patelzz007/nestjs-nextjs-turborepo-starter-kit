import { describe, expect, it } from "vitest";

import { itemAt } from "../list-item";

describe("itemAt", () => {
	const LETTERS: readonly string[] = ["a", "b", "c"];

	it("reads an item from the start or, with a negative index, from the end", () => {
		expect(itemAt(LETTERS, 1, "-")).toBe("b");
		expect(itemAt(LETTERS, -1, "-")).toBe("c");
	});

	it("stands the fallback in past either end, and for an empty list", () => {
		expect(itemAt(LETTERS, 3, "-")).toBe("-");
		expect(itemAt(LETTERS, -4, "-")).toBe("-");
		expect(itemAt([], 0, "-")).toBe("-");
	});
});
