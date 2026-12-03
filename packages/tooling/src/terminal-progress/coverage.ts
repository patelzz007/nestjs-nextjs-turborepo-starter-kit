// Test coverage as the hooks' display shows it: what each package's test run reported (its `text-summary` block,
// read by task-output.ts), summed, and how it moved since the last good run. Only ever shown: the coverage floors
// themselves are enforced by each package's own test runner, whose exit code decides the check.
import { formatCount, type Tint } from "./text.ts";

export type CoverageMetric = "statements" | "branches" | "functions" | "lines";

export const COVERAGE_METRICS: readonly CoverageMetric[] = ["statements", "branches", "functions", "lines"];

/** Each metric's name on screen, and its one-letter form for a narrow column. */
export const COVERAGE_NAMES: Readonly<Record<CoverageMetric, string>> = { statements: "Statements", branches: "Branches", functions: "Functions", lines: "Lines" };
export const COVERAGE_LETTERS: Readonly<Record<CoverageMetric, string>> = { statements: "S", branches: "B", functions: "F", lines: "L" };

export interface CoverageCount {
	readonly covered: number;
	readonly total: number;
}

/** A package's coverage: the metrics it has reported so far (the runner prints them one line at a time). */
export interface CoverageReport {
	readonly statements?: CoverageCount;
	readonly branches?: CoverageCount;
	readonly functions?: CoverageCount;
	readonly lines?: CoverageCount;
}

export const NO_COVERAGE: CoverageReport = {};

const FULL_PERCENT = 100;
/** The repository's coverage target (rules/11-testing-vitest.md): above 95% on every metric. Below it shows red. */
export const COVERAGE_TARGET_PERCENT = 95;
/** One decimal place: enough to tell 99.9% from 100%. */
const PERCENT_DECIMALS = 1;
const DECIMAL_SCALE = 10 ** PERCENT_DECIMALS;

/** How many of a metric's items no test reached. */
export function missedCount({ covered, total }: CoverageCount): number {
	return Math.max(total - covered, 0);
}

/** A metric with nothing to measure (a package without functions) is complete, as the runners report it. */
export function coveragePercent({ covered, total }: CoverageCount): number {
	return total === 0 ? FULL_PERCENT : (covered / total) * FULL_PERCENT;
}

/** Rounded down, so a metric one item short never reads `100.0%`. */
export function formatPercent(percent: number): string {
	if (percent >= FULL_PERCENT) {
		return "100%";
	}
	return `${(Math.floor(percent * DECIMAL_SCALE) / DECIMAL_SCALE).toFixed(PERCENT_DECIMALS)}%`;
}

export function hasCoverage(report: CoverageReport): boolean {
	return COVERAGE_METRICS.some((metric) => report[metric] !== undefined);
}

function addCounts(sum: CoverageCount | undefined, count: CoverageCount | undefined): CoverageCount | undefined {
	if (count === undefined) {
		return sum;
	}
	return sum === undefined ? count : { covered: sum.covered + count.covered, total: sum.total + count.total };
}

/** Several packages' coverage as one: each metric summed over the packages that reported it. */
export function sumCoverage(reports: readonly CoverageReport[]): CoverageReport {
	return reports.reduce<CoverageReport>(
		(sum, report) => COVERAGE_METRICS.reduce<CoverageReport>((current, metric) => withMetric(current, metric, addCounts(current[metric], report[metric])), sum),
		NO_COVERAGE,
	);
}

/** The report with one metric set; an undefined count leaves it as it was. */
export function withMetric(report: CoverageReport, metric: CoverageMetric, count: CoverageCount | undefined): CoverageReport {
	return count === undefined ? report : { ...report, [metric]: count };
}

/** Green at 100%, yellow at or above the target, red below it. */
export function coverageTint(percent: number, tint: Tint): (text: string) => string {
	if (percent >= FULL_PERCENT) {
		return tint.pass;
	}
	return percent >= COVERAGE_TARGET_PERCENT ? tint.warn : tint.fail;
}

/** The weakest metric's percentage, or undefined with none reported. */
export function lowestPercent(report: CoverageReport): number | undefined {
	const percents = COVERAGE_METRICS.flatMap((metric) => {
		const count = report[metric];
		return count === undefined ? [] : [coveragePercent(count)];
	});
	return percents.length === 0 ? undefined : Math.min(...percents);
}

/**
 * How the uncovered items moved since an earlier report, one phrase per metric that moved (`S 3 fewer uncovered`).
 * Only metrics both reports have are compared.
 */
export function coverageMovement(before: CoverageReport, after: CoverageReport): readonly string[] {
	return COVERAGE_METRICS.flatMap((metric) => {
		const was = before[metric];
		const now = after[metric];
		if (was === undefined || now === undefined) {
			return [];
		}
		const change = missedCount(now) - missedCount(was);
		if (change === 0) {
			return [];
		}
		return [`${COVERAGE_LETTERS[metric]} ${formatCount(Math.abs(change))} ${change < 0 ? "fewer" : "more"} uncovered`];
	});
}
