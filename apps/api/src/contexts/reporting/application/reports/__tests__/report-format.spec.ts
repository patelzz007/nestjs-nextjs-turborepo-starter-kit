import { DEFAULT_SALE_CURRENCY } from "@workspace/shared";
import { describe, expect, it } from "vitest";

import { formatChange } from "../report-format";

const TWELVE_AND_A_HALF_PERCENT = 12.5;
const THREE = 3;

describe("formatChange", () => {
	it("says there was no change when the value stayed the same", () => {
		expect(formatChange(0, null, "count", DEFAULT_SALE_CURRENCY)).toBe("No change vs previous period");
	});

	it("gives a rise as a signed percentage of the previous value", () => {
		expect(formatChange(THREE, TWELVE_AND_A_HALF_PERCENT, "count", DEFAULT_SALE_CURRENCY)).toBe("+12.5% vs previous period");
	});

	it("gives a fall with no previous base as the signed amount in its unit", () => {
		expect(formatChange(-THREE, null, "count", DEFAULT_SALE_CURRENCY)).toBe("-3 vs previous period (no base)");
	});
});
