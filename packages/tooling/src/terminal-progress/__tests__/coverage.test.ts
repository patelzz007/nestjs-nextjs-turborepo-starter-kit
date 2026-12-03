import { describe, expect, it } from "vitest";

import {
	COVERAGE_TARGET_PERCENT,
	coverageMovement,
	coveragePercent,
	coverageTint,
	formatPercent,
	hasCoverage,
	lowestPercent,
	missedCount,
	NO_COVERAGE,
	sumCoverage,
	withMetric,
	type CoverageReport,
} from "../coverage.ts";
import type { Tint } from "../text.ts";

/** Each colour wraps its text in a tag, so a test can see which one was used. */
const TAGGED: Tint = {
	title: (text) => `<title>${text}`,
	active: (text) => `<active>${text}`,
	pass: (text) => `<pass>${text}`,
	fail: (text) => `<fail>${text}`,
	warn: (text) => `<warn>${text}`,
	quiet: (text) => `<quiet>${text}`,
};

const API: CoverageReport = {
	statements: { covered: 98, total: 100 },
	branches: { covered: 40, total: 50 },
	functions: { covered: 10, total: 10 },
	lines: { covered: 90, total: 90 },
};
const UI: CoverageReport = { statements: { covered: 2, total: 2 }, lines: { covered: 5, total: 10 } };

describe("missedCount and coveragePercent", () => {
	it("counts what no test reached, and the share that was", () => {
		expect(missedCount({ covered: 7, total: 10 })).toBe(3);
		expect(missedCount({ covered: 10, total: 9 })).toBe(0);
		expect(coveragePercent({ covered: 1, total: 4 })).toBe(25);
	});

	it("treats a metric with nothing to measure as complete", () => {
		expect(coveragePercent({ covered: 0, total: 0 })).toBe(100);
	});
});

describe("formatPercent", () => {
	it("rounds down to one decimal, so one item short never reads 100%", () => {
		expect(formatPercent(100)).toBe("100%");
		expect(formatPercent(99.999)).toBe("99.9%");
		expect(formatPercent(85)).toBe("85.0%");
	});
});

describe("hasCoverage", () => {
	it("is true once any metric is in", () => {
		expect(hasCoverage(NO_COVERAGE)).toBe(false);
		expect(hasCoverage({ branches: { covered: 0, total: 0 } })).toBe(true);
	});
});

describe("sumCoverage", () => {
	it("adds each metric over the packages that reported it", () => {
		expect(sumCoverage([API, UI])).toStrictEqual({
			statements: { covered: 100, total: 102 },
			branches: { covered: 40, total: 50 },
			functions: { covered: 10, total: 10 },
			lines: { covered: 95, total: 100 },
		});
		expect(sumCoverage([])).toStrictEqual(NO_COVERAGE);
	});
});

describe("withMetric", () => {
	it("sets one metric, and leaves the report alone without a count", () => {
		expect(withMetric(NO_COVERAGE, "lines", { covered: 1, total: 2 })).toStrictEqual({ lines: { covered: 1, total: 2 } });
		expect(withMetric(UI, "lines", undefined)).toBe(UI);
	});
});

describe("coverageTint", () => {
	it("is green at 100%, yellow at or above the target, red below it", () => {
		expect(coverageTint(100, TAGGED)("x")).toBe("<pass>x");
		expect(coverageTint(COVERAGE_TARGET_PERCENT, TAGGED)("x")).toBe("<warn>x");
		expect(coverageTint(COVERAGE_TARGET_PERCENT - 1, TAGGED)("x")).toBe("<fail>x");
	});
});

describe("lowestPercent", () => {
	it("gives the weakest metric, or nothing before any is in", () => {
		expect(lowestPercent(API)).toBe(80);
		expect(lowestPercent(NO_COVERAGE)).toBeUndefined();
	});
});

describe("coverageMovement", () => {
	it("says which metrics gained or lost uncovered items, comparing only what both have", () => {
		const after: CoverageReport = { ...API, statements: { covered: 100, total: 100 }, branches: { covered: 40, total: 1052 } };

		expect(coverageMovement(API, after)).toStrictEqual(["S 2 fewer uncovered", "B 1,002 more uncovered"]);
		expect(coverageMovement(API, API)).toStrictEqual([]);
		expect(coverageMovement(UI, API)).toStrictEqual(["S 2 more uncovered", "L 5 fewer uncovered"]);
	});
});
