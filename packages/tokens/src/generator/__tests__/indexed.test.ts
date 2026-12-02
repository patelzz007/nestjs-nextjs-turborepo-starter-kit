import { describe, expect, it } from "vitest";

import { IndexOutOfRangeError, valueAt } from "../indexed";

describe("valueAt", () => {
	it("reads an element of an array or a typed buffer", () => {
		expect(valueAt([3, 4, 5], 2)).toBe(5);
		expect(valueAt(Uint8Array.of(7, 0), 1)).toBe(0);
	});

	it("fails loudly past either end instead of reading 0", () => {
		expect(() => valueAt(Uint8Array.of(7), 1)).toThrow(IndexOutOfRangeError);
		expect(() => valueAt([1, 2], -1)).toThrow("index -1 is outside 0..1");
	});
});
