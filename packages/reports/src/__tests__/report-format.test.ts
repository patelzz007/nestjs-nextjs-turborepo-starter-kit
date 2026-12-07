import { describe, expect, it } from "vitest";

import { formatRange, formatTimestampUtc, minorToDecimalString, minorToMajor, REPORT_INTERVAL_LABELS, ReportFormatter } from "../report-format";
import { FIXTURE_TIME_ZONE, FIXTURE_WEEK_START, MYR } from "./fixtures/report-fixture";

const YEN = { code: "JPY", minorUnitExponent: 0 };
const formatter = new ReportFormatter("en-MY");

describe("locale-free formatting", () => {
	it("turns minor units into major units and an exact decimal string", () => {
		expect(minorToMajor(1850, MYR)).toBe(18.5);
		expect(minorToDecimalString(1850, MYR)).toBe("18.50");
		expect(minorToDecimalString(1850, YEN)).toBe("1850");
	});

	it("stamps an instant in UTC to the minute, and names a range by its first and last included day", () => {
		expect(formatTimestampUtc(Date.UTC(2026, 9, 5, 9, 30, 59))).toBe("2026-10-05 09:30 UTC");
		expect(formatRange({ from: FIXTURE_WEEK_START, to: FIXTURE_WEEK_START + 7 * 86_400_000, timeZone: FIXTURE_TIME_ZONE })).toBe(
			"2026-09-07 to 2026-09-13 (Asia/Kuala_Lumpur)",
		);
		expect(REPORT_INTERVAL_LABELS.week).toBe("Weekly (Monday start)");
	});
});

describe("ReportFormatter", () => {
	it("formats money with the currency symbol (reusing the formatter), counts, percentages and compact axis values", () => {
		expect(formatter.money(123_450, MYR)).toMatch(/^RM\s1,234\.50$/u);
		expect(formatter.money(1, MYR)).toMatch(/^RM\s0\.01$/u);
		expect(formatter.count(1234)).toBe("1,234");
		expect(formatter.percent(12.5)).toBe("12.5%");
		expect(formatter.compact(123_450, "money", MYR)).toBe("1.2K");
		expect(formatter.compact(1500, "count", MYR)).toBe("1.5K");
	});

	it("formats a value in each unit", () => {
		expect(formatter.unitValue(500, "money", MYR)).toMatch(/^RM\s5\.00$/u);
		expect([formatter.unitValue(5, "count", MYR), formatter.unitValue(5, "percent", MYR)]).toStrictEqual(["5", "5.0%"]);
	});

	it("says there was no change, a rise as a percentage, or a fall without a base as the amount", () => {
		expect(formatter.change(0, null, "count", MYR)).toBe("No change vs previous period");
		expect(formatter.change(3, 12.5, "count", MYR)).toBe("+12.5% vs previous period");
		expect(formatter.change(-3, null, "count", MYR)).toBe("-3 vs previous period (no base)");
	});

	it("labels a bucket start in the report's zone, by bucket width", () => {
		expect(formatter.bucketLabel(FIXTURE_WEEK_START, "day", FIXTURE_TIME_ZONE)).toBe("7 Sept");
		expect(formatter.bucketLabel(FIXTURE_WEEK_START, "week", FIXTURE_TIME_ZONE)).toBe("7 Sept");
		expect(formatter.bucketLabel(FIXTURE_WEEK_START, "month", FIXTURE_TIME_ZONE)).toBe("Sept 2026");
	});
});
