import { describe, expect, it } from "vitest";

import { isLowStock, LOW_STOCK_SHARE, percentLeft } from "@/contexts/rewards/lib/reward-stock";

describe("isLowStock", () => {
	it.each([
		["a fifth left, exactly", 20, 100, true],
		["just over a fifth left", 21, 100, false],
		["a full stock", 100, 100, false],
		["one left of a thousand (rounds to 0%)", 1, 1_000, true],
		["one left of one", 1, 1, false],
		["one left of five", 1, 5, true],
	])("is %s → %s", (_label, remaining, total, expected) => {
		expect(isLowStock(remaining, total)).toBe(expected);
	});

	it("never calls a sold-out offer low: it is out, not scarce", () => {
		expect(isLowStock(0, 100)).toBe(false);
	});

	it("never calls an offer without a stock total low", () => {
		expect(isLowStock(3, 0)).toBe(false);
	});

	it("draws the line at a fifth of the stock", () => {
		expect(LOW_STOCK_SHARE).toBe(0.2);
	});
});

describe("percentLeft", () => {
	it.each([
		[28, 35, 80],
		[2, 40, 5],
		[1, 1_000, 0],
		[1, 3, 33],
		[2, 3, 67],
		[0, 10, 0],
		[5, 0, 0],
	])("%i of %i left is %i%%", (remaining, total, expected) => {
		expect(percentLeft(remaining, total)).toBe(expected);
	});
});
