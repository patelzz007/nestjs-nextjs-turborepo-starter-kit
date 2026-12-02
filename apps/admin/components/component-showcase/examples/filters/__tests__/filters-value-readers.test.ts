// The custom editors' readers of a stored filter value: a restored query can hold anything that was persisted, so
// each reader takes only the shape it understands and gives up on the rest.
import { toFilterDateValue } from "@workspace/ui/components/filters/filters-date";
import { describe, expect, it } from "vitest";

import { dateRangeOf, singleDateOf } from "../filters-5";
import { bandOf, numberOf } from "../filters-6";
import { accessCodeText, keywordSummary, spendText } from "../filters-9";
import { fieldLabelOf } from "../filters-12";

describe("filters-12 field labels", () => {
	it("names a field in the chosen language and keeps an id no field owns", () => {
		expect(fieldLabelOf("de", "assignee")).toBe("Bearbeiter");
		expect(fieldLabelOf("ja", "no-such-field")).toBe("no-such-field");
	});
});

function range(from: string, to: string): string {
	return `${from} to ${to}`;
}

const JUNE_1 = toFilterDateValue(new Date(2026, 5, 1));
const JUNE_9 = toFilterDateValue(new Date(2026, 5, 9));

describe("filters-5 date readers", () => {
	it("reads one date, the start of a stored range, or nothing", () => {
		expect(singleDateOf(JUNE_1)).toEqual(JUNE_1);
		expect(singleDateOf([JUNE_1, JUNE_9])).toEqual(JUNE_1);
		expect(singleDateOf(["not a date"])).toBeUndefined();
		expect(singleDateOf(42)).toBeUndefined();
		expect(singleDateOf(undefined)).toBeUndefined();
	});

	it("reads a range only when both bounds are dates", () => {
		expect(dateRangeOf([JUNE_1, JUNE_9])).toEqual([JUNE_1, JUNE_9]);
		expect(dateRangeOf([JUNE_1, "later"])).toBeUndefined();
		expect(dateRangeOf(JUNE_1)).toBeUndefined();
	});
});

describe("filters-9 chip text", () => {
	it("says one amount, a range, or any amount", () => {
		expect(spendText(1200, range)).toMatch(/1,200/u);
		expect(spendText([100, 500], range)).toMatch(/100 to .*500/u);
		expect(spendText([100, "lots"], range)).toBe("any amount");
		expect(spendText("lots", range)).toBe("any amount");
	});

	it("names the first keyword and counts the rest, or none", () => {
		expect(keywordSummary(["refund", "chargeback", "dispute"])).toEqual({ first: "refund", more: 2 });
		expect(keywordSummary(["refund"])).toEqual({ first: "refund", more: 0 });
		expect(keywordSummary([])).toBeUndefined();
	});

	it("shows a typed access code, and nothing for an empty or non-text value", () => {
		expect(accessCodeText("ABC123")).toBe("ABC123");
		expect(accessCodeText("")).toBeUndefined();
		expect(accessCodeText(7)).toBeUndefined();
	});
});

describe("filters-6 number readers", () => {
	it("reads a band only when both bounds are numbers, and one number only when it is one", () => {
		expect(bandOf([2, 8])).toEqual([2, 8]);
		expect(bandOf([2, "eight"])).toBeUndefined();
		expect(bandOf(5)).toBeUndefined();
		expect(numberOf(5)).toBe(5);
		expect(numberOf("5")).toBeUndefined();
	});
});
