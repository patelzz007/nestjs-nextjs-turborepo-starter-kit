// The rows of each dashboard view. Rows are drawn on demand, so a log of thousands of lines only pays for what is on
// screen.
import { formatDuration } from "../shared/format-duration.ts";
import type { ChangedFile, ChangeSummary } from "./change-summary.ts";
import {
	COVERAGE_LETTERS,
	COVERAGE_METRICS,
	COVERAGE_NAMES,
	COVERAGE_TARGET_PERCENT,
	coveragePercent,
	coverageTint,
	formatPercent,
	hasCoverage,
	lowestPercent,
	missedCount,
	sumCoverage,
	type CoverageCount,
	type CoverageReport,
} from "./coverage.ts";
import type { DashboardState, ViewId } from "./dashboard.ts";
import type { CheckProgress, PackageProgress, TestFileLine } from "./progress.ts";
import type { Stage } from "./task-output.ts";
import { fitEnd, fitStart, formatCount, plural, shortPackage, type Tint } from "./text.ts";

/** One line of output, with its package when turbo named one. */
export interface LogLine {
	readonly workspace: string | undefined;
	readonly text: string;
}

export interface PanelData {
	readonly checks: readonly CheckProgress[];
	readonly log: readonly LogLine[];
	readonly changes: ChangeSummary;
}

export interface PanelContext {
	readonly width: number;
	readonly tint: Tint;
	readonly nowMs: number;
	readonly spinner: string;
}

export interface Panel {
	readonly length: number;
	/** Whether it follows its newest row. */
	readonly tail: boolean;
	/** What to show with no rows. */
	readonly empty: string;
	row(index: number): string;
	/** The package a row stands for. */
	packageAt(index: number): string | undefined;
}

const INDENT = "  ";
/** Always between a package and what follows it: `analytics-consumer` filled the old fixed column to the last character. */
const GUTTER = "  ";
/** The package column fits the longest name on screen, within these bounds. */
const MIN_PACKAGE_COLUMN = 4;
const MAX_PACKAGE_COLUMN = 24;
const COUNT_COLUMN = 10;
const PACKAGE_COUNTS_COLUMN = 26;
const TIME_COLUMN = 8;
const STATE_COLUMN = 9;
const LINES_COLUMN = 8;
/** Below this width the path is the whole row. */
const NARROW_WIDTH = 60;
const MS_PER_SECOND = 1000;
/** A test file this slow has its time in yellow: worth a look when the run drags. */
export const SLOW_FILE_MS = 10_000;
/** The packages view's coverage column: the package's weakest metric, `99.8%`, and a gap. */
const COVERAGE_COLUMN = 7;
/** A coverage cell with room for what is left to cover: ` 99.8% 1,234 left`. */
const WIDE_COVERAGE_CELL = 18;
/** A coverage cell with the percentage alone. */
const NARROW_COVERAGE_CELL = 8;
/** The percentage at the start of a coverage cell. */
const PERCENT_COLUMN = 6;
const TOTAL_LABEL = "All packages";
const COVERAGE_TITLE = "Coverage";
const STILL_NEEDED_LABEL = "Still needed for 100%";
/** The narrowest package name the coverage table shows; below it the table gives way to a note. */
const MIN_COVERAGE_NAME = 4;
/** The width that note asks for: the indents, the narrowest name, and four narrow cells. */
const MIN_COVERAGE_WIDTH = INDENT.length + INDENT.length + MIN_COVERAGE_NAME + GUTTER.length + COVERAGE_METRICS.length * NARROW_COVERAGE_CELL;

/** A test file's time: most take milliseconds, which `0.0s` would hide. */
export function fileTime(durationMs: number | undefined): string {
	if (durationMs === undefined) {
		return "";
	}
	return durationMs < MS_PER_SECOND ? `${String(Math.round(durationMs))}ms` : formatDuration(durationMs);
}

function listPanel(rows: readonly string[], empty: string, tail = false): Panel {
	return { length: rows.length, tail, empty, row: (index) => rows.at(index) ?? "", packageAt: () => undefined };
}

/** How wide the package column is for these packages: as wide as the longest, within bounds. */
export function packageColumn(workspaces: readonly (string | undefined)[]): number {
	const longest = workspaces.reduce((widest, workspace) => Math.max(widest, shortPackage(workspace ?? "").length), 0);
	return Math.min(Math.max(longest, MIN_PACKAGE_COLUMN), MAX_PACKAGE_COLUMN);
}

/** A package name in its column, and the gutter after it. */
function ownerCell(workspace: string | undefined, column: number): string {
	return `${fitEnd(shortPackage(workspace ?? ""), column).padEnd(column)}${GUTTER}`;
}

/** A path fitted to its room, its folder dim so the file's own name stands out. */
function pathCell(path: string, room: number, tint: Tint): string {
	const fitted = fitStart(path, room);
	const nameStart = fitted.lastIndexOf("/") + 1;
	return `${tint.quiet(fitted.slice(0, nameStart))}${fitted.slice(nameStart)}${" ".repeat(Math.max(room - fitted.length, 0))}`;
}

function fileRow(file: TestFileLine, column: number, { width, tint }: PanelContext): string {
	const wide = width >= NARROW_WIDTH;
	const tests = wide ? (file.tests === undefined ? "" : plural(file.tests, "test")).padStart(COUNT_COLUMN) : "";
	const time = wide ? fileTime(file.durationMs).padStart(TIME_COLUMN) : "";
	const slow = file.durationMs !== undefined && file.durationMs >= SLOW_FILE_MS;
	const owner = wide ? ownerCell(file.workspace, column) : "";
	const room = width - INDENT.length - "✓ ".length - owner.length - tests.length - time.length;
	return `${INDENT}${file.passed ? tint.pass("✓") : tint.fail("✗")} ${tint.quiet(owner)}${pathCell(file.file, room, tint)}${tint.quiet(tests)}${slow ? tint.warn(time) : tint.quiet(time)}`;
}

/** Test files, their package column sized to them. */
function filesPanel(files: readonly TestFileLine[], empty: string, tail: boolean, context: PanelContext): Panel {
	const column = packageColumn(files.map((file) => file.workspace));
	return {
		length: files.length,
		tail,
		empty,
		row: (index): string => {
			const file = files.at(index);
			return file === undefined ? "" : fileRow(file, column, context);
		},
		packageAt: () => undefined,
	};
}

function stageRow(stage: Stage, { width, tint, spinner }: PanelContext): string {
	const room = width - INDENT.length - "✓ ".length;
	const marks: Readonly<Record<Stage["status"], string>> = { running: tint.active(spinner), passed: tint.pass("✓"), failed: tint.fail("✗"), skipped: tint.quiet("↓") };
	return `${INDENT}${marks[stage.status]} ${fitEnd(stage.text, room)}`;
}

function logRow(line: LogLine, column: number | undefined, { width, tint }: PanelContext): string {
	const owner = column === undefined ? "" : ownerCell(line.workspace, column);
	return `${INDENT}${tint.quiet(owner)}${fitEnd(line.text, width - INDENT.length - owner.length)}`;
}

function logPanel(lines: readonly LogLine[], showOwner: boolean, empty: string, context: PanelContext): Panel {
	const column = showOwner ? packageColumn(lines.map((line) => line.workspace)) : undefined;
	return {
		length: lines.length,
		tail: true,
		empty,
		row: (index) => logRow(lines.at(index) ?? { workspace: undefined, text: "" }, column, context),
		packageAt: () => undefined,
	};
}

/** What's happening now: test files as they finish, lint-staged's steps, or else the raw output. */
function livePanel({ checks, log }: PanelData, context: PanelContext): Panel {
	const current = checks.find((check) => check.status === "running") ?? checks.findLast((check) => check.status !== "waiting");
	if (current !== undefined && current.stages.length > 0) {
		return listPanel(
			current.stages.map((stage) => stageRow(stage, context)),
			"",
			true,
		);
	}
	if (current !== undefined && current.recent.length > 0) {
		return filesPanel(current.recent, "", true, context);
	}
	return logPanel(
		log.filter((line) => line.text.trim().length > 0),
		true,
		"Starting…",
		context,
	);
}

function packageState(item: PackageProgress, check: CheckProgress, spinner: string, tint: Tint): { readonly mark: string; readonly text: string } {
	if (item.failed) {
		return { mark: tint.fail("✗"), text: "failed" };
	}
	if (item.cached) {
		return { mark: tint.pass("✓"), text: "cached" };
	}
	if (item.startedAtMs === undefined) {
		return { mark: tint.quiet("○"), text: check.status === "running" ? "waiting" : "not run" };
	}
	if (item.finished || check.status === "passed") {
		return { mark: tint.pass("✓"), text: "passed" };
	}
	return check.status === "running" ? { mark: tint.active(spinner), text: "running" } : { mark: tint.quiet("–"), text: "stopped" };
}

/** A package's weakest coverage metric, coloured by how close it is to 100%; blank before it has reported. */
function lowestCoverageCell(coverage: CoverageReport, tint: Tint): string {
	const lowest = lowestPercent(coverage);
	return lowest === undefined ? " ".repeat(COVERAGE_COLUMN) : coverageTint(lowest, tint)(formatPercent(lowest).padStart(COVERAGE_COLUMN));
}

function packageRow(item: PackageProgress, check: CheckProgress, selected: boolean, { width, tint, spinner }: PanelContext): string {
	const { mark, text } = packageState(item, check, spinner, tint);
	const time = item.startedAtMs === undefined || item.cached ? "" : formatDuration(Number(item.lastLineAtMs) - item.startedAtMs); // a package starts with its first line
	const counts = item.testFiles === 0 ? "" : `${plural(item.testFiles, "file")} · ${plural(item.tests, "test")}`;
	const nameRoom = width - INDENT.length - "▸ ✓ ".length - STATE_COLUMN - PACKAGE_COUNTS_COLUMN - COVERAGE_COLUMN - TIME_COLUMN;
	const name = fitEnd(shortPackage(item.name), nameRoom - GUTTER.length).padEnd(Math.max(nameRoom, 0));
	return `${INDENT}${selected ? tint.active("▸") : " "} ${mark} ${selected ? tint.title(name) : name}${tint.quiet(`${text.padEnd(STATE_COLUMN)}${counts.padEnd(PACKAGE_COUNTS_COLUMN)}`)}${lowestCoverageCell(item.coverage, tint)}${tint.quiet(time.padStart(TIME_COLUMN))}`;
}

function packagesPanel(checks: readonly CheckProgress[], selected: number, context: PanelContext): Panel {
	const check = checks.find((item) => item.status === "running" && item.packages.size > 0) ?? checks.findLast((item) => item.packages.size > 0);
	const items = check === undefined ? [] : [...check.packages.values()];
	return {
		length: items.length,
		tail: false,
		empty: "No packages yet. This check isn't split by package, or it hasn't started.",
		row: (index) => (check === undefined || items[index] === undefined ? "" : packageRow(items[index], check, index === selected, context)),
		packageAt: (index) => items.at(index)?.name,
	};
}

function slowestPanel(checks: readonly CheckProgress[], context: PanelContext): Panel {
	// Only timed files join a check's slowest list.
	const files = checks.flatMap((check) => check.slowest).toSorted((a, b) => Number(b.durationMs) - Number(a.durationMs));
	return filesPanel(files, "Nothing timed yet. Test files appear here as they finish.", false, context);
}

function problemRows(check: CheckProgress, { width, tint }: PanelContext): readonly string[] {
	const room = width - INDENT.length - "✗ ".length;
	const heading = `${INDENT}${tint.fail("✗")} ${tint.title(check.label)}`;
	const tests = check.failedTests.map((name) => `${INDENT}  ${fitEnd(name, room)}`);
	const files = tests.length > 0 ? [] : check.failedFiles.map((file) => `${INDENT}  ${fitStart(file.file, room)}`);
	const log = check.failureLog.map((line) => tint.quiet(`${INDENT}  ${fitEnd(line, room)}`));
	return [heading, ...tests, ...files, ...(log.length > 0 ? ["", ...log, ""] : [""])];
}

function problemsPanel(checks: readonly CheckProgress[], context: PanelContext): Panel {
	const failing = checks.filter((check) => check.status === "failed" || check.failedTests.length > 0 || check.failedFiles.length > 0);
	return listPanel(
		failing.flatMap((check) => problemRows(check, context)),
		"No problems so far.",
	);
}

function changedFileRow(file: ChangedFile, { width, tint }: PanelContext): string {
	const binary = file.added === undefined && file.removed === undefined;
	const added = tint.pass(`+${formatCount(file.added ?? 0)}`.padStart(LINES_COLUMN));
	const removed = tint.fail(`−${formatCount(file.removed ?? 0)}`.padStart(LINES_COLUMN));
	const lines = binary ? tint.quiet("binary".padStart(LINES_COLUMN + LINES_COLUMN)) : `${added}${removed}`;
	return `${INDENT}${lines}  ${fitStart(file.path, width - INDENT.length - LINES_COLUMN - LINES_COLUMN - INDENT.length)}`;
}

function changesPanel({ commits, files }: ChangeSummary, context: PanelContext): Panel {
	const { width, tint } = context;
	const commitRows = commits.map((commit) => `${INDENT}${tint.active(commit.hash)}  ${fitEnd(commit.subject, width - INDENT.length - commit.hash.length - INDENT.length)}`);
	const rows = [
		...(commitRows.length > 0 ? [`${INDENT}${tint.title(plural(commits.length, "commit"))}`, ...commitRows, ""] : []),
		...(files.length > 0 ? [`${INDENT}${tint.title(plural(files.length, "file"))}`, ...files.map((file) => changedFileRow(file, context))] : []),
	];
	return listPanel(rows, "Git couldn't say what changed. The checks run the same.");
}

/** One metric: its percentage, coloured, and when the cell is wide enough how many items are still uncovered. */
function coverageCell(count: CoverageCount | undefined, cell: number, tint: Tint): string {
	if (count === undefined) {
		return tint.quiet("–".padStart(PERCENT_COLUMN).padEnd(cell));
	}
	const percent = coverageTint(coveragePercent(count), tint)(formatPercent(coveragePercent(count)).padStart(PERCENT_COLUMN));
	const missed = missedCount(count);
	const left = cell === WIDE_COVERAGE_CELL && missed > 0 ? ` ${formatCount(missed)} left` : "";
	return `${percent}${tint.quiet(fitEnd(left, cell - PERCENT_COLUMN).padEnd(cell - PERCENT_COLUMN))}`;
}

/** Why a package has no coverage to show yet. */
function noCoverageText(item: PackageProgress, check: CheckProgress): string {
	if (item.startedAtMs === undefined && !item.cached) {
		return check.status === "running" ? "waiting" : "not run";
	}
	return check.status === "running" && !item.finished ? "running…" : "no coverage reported";
}

function coverageRow(label: string, coverage: CoverageReport, column: number, cell: number, tint: Tint): string {
	return `${fitEnd(label, column).padEnd(column)}${GUTTER}${COVERAGE_METRICS.map((metric) => coverageCell(coverage[metric], cell, tint)).join("")}`;
}

/** What is left before every metric is at 100%, added up over the packages; plain and fitted when colour won't fit. */
function stillNeededRow(total: CoverageReport, width: number, tint: Tint): string {
	const missed = COVERAGE_METRICS.map((metric) => {
		const count = total[metric];
		return { metric, missed: count === undefined ? 0 : missedCount(count) };
	});
	const plain = `${STILL_NEEDED_LABEL}  ${missed.map((item) => `${COVERAGE_LETTERS[item.metric]} ${formatCount(item.missed)}`).join(" · ")}`;
	if (plain.length > width) {
		return fitEnd(plain, width);
	}
	const parts = missed.map((item) => `${COVERAGE_LETTERS[item.metric]} ${(item.missed === 0 ? tint.pass : tint.warn)(formatCount(item.missed))}`);
	return `${tint.title(STILL_NEEDED_LABEL)}  ${parts.join(tint.quiet(" · "))}`;
}

/** The check whose packages reported coverage: the unit tests. */
function coverageCheck(checks: readonly CheckProgress[]): CheckProgress | undefined {
	return checks.find((item) => [...item.packages.values()].some((pkg) => hasCoverage(pkg.coverage)));
}

/**
 * Each package's statements, branches, functions and lines as its test runner reported them, their total, and how many
 * of each are still uncovered, in rows no wider than `width` (no indent: the caller adds its own). A cell also says how
 * many items are left when there is room for it. Empty before any package has reported.
 */
export function coverageTable(checks: readonly CheckProgress[], width: number, tint: Tint): readonly string[] {
	const check = coverageCheck(checks);
	if (check === undefined) {
		return [];
	}
	const items = [...check.packages.values()];
	const reported = items.filter((item) => hasCoverage(item.coverage));
	const total = sumCoverage(reported.map((item) => item.coverage));
	const metricsWidth = (cell: number): number => GUTTER.length + COVERAGE_METRICS.length * cell;
	const wanted = Math.max(packageColumn(items.map((item) => item.name)), TOTAL_LABEL.length);
	const wide = wanted + metricsWidth(WIDE_COVERAGE_CELL) <= width;
	const cell = wide ? WIDE_COVERAGE_CELL : NARROW_COVERAGE_CELL;
	// A narrow terminal shortens the names before a row could wrap.
	const column = Math.min(wanted, width - metricsWidth(cell));
	if (column < MIN_COVERAGE_NAME) {
		return [fitEnd(`Coverage: widen the terminal to see each package (${String(MIN_COVERAGE_WIDTH)} columns).`, width)];
	}
	const header = COVERAGE_METRICS.map((metric) => (wide ? COVERAGE_NAMES[metric] : COVERAGE_LETTERS[metric]).padStart(PERCENT_COLUMN).padEnd(cell)).join("");
	const rows = items.map((item) =>
		hasCoverage(item.coverage)
			? coverageRow(shortPackage(item.name), item.coverage, column, cell, tint)
			: `${fitEnd(shortPackage(item.name), column).padEnd(column)}${GUTTER}${tint.quiet(fitEnd(noCoverageText(item, check), metricsWidth(cell) - GUTTER.length))}`,
	);
	const legend = `${formatCount(reported.length)} of ${plural(items.length, "package")} reported · green 100% · yellow ≥ ${String(COVERAGE_TARGET_PERCENT)}% · red below`;
	// The totals lead, so a long list of packages doesn't push them out of sight.
	return [
		`${tint.title(COVERAGE_TITLE)}  ${tint.quiet(fitEnd(legend, width - COVERAGE_TITLE.length - GUTTER.length))}`,
		stillNeededRow(total, width, tint),
		"",
		tint.quiet(`${"".padEnd(column)}${GUTTER}${header}`),
		coverageRow(TOTAL_LABEL, total, column, cell, tint),
		tint.quiet("─".repeat(Math.max(width, 0))),
		...rows,
	];
}

function coveragePanel(checks: readonly CheckProgress[], { width, tint }: PanelContext): Panel {
	return listPanel(
		coverageTable(checks, width - INDENT.length - INDENT.length, tint).map((row) => (row === "" ? "" : `${INDENT}${row}`)),
		"No coverage yet. Each package's statements, branches, functions and lines show here once its tests finish.",
	);
}

/** Every key, with what it does: the hint row only has room for the common ones. */
const HELP_KEYS: readonly (readonly [keys: string, does: string])[] = [
	["← → · tab · h l", "previous / next view"],
	["1 – 7", "jump to a view"],
	["↑ ↓ · j k · wheel", "scroll (in Packages: move the selection)"],
	["PgUp PgDn", "a page at a time"],
	["g · G", "first row · newest row (and follow it again)"],
	["enter", "in Packages: that package's log"],
	["esc", "close this list, or back from one package's log"],
	["?", "show or hide this list"],
	["q q · Ctrl+C", "cancel (q asks first)"],
];
const HELP_KEY_COLUMN = 20;

function helpPanel({ width, tint }: PanelContext): Panel {
	const rows = HELP_KEYS.map(([keys, does]) => `${INDENT}${tint.active(keys.padEnd(HELP_KEY_COLUMN))}${fitEnd(does, width - INDENT.length - HELP_KEY_COLUMN)}`);
	return listPanel([`${INDENT}${tint.title("Keys")}`, "", ...rows, "", tint.quiet(`${INDENT}Hold Option (macOS) or Shift to select text with the mouse.`)], "");
}

/** The rows of the view on screen. */
export function buildPanel({ view, selected, logFilter, help }: DashboardState, data: PanelData, context: PanelContext): Panel {
	if (help) {
		return helpPanel(context);
	}
	const panels: Readonly<Record<ViewId, () => Panel>> = {
		live: () => livePanel(data, context),
		packages: () => packagesPanel(data.checks, selected, context),
		slowest: () => slowestPanel(data.checks, context),
		problems: () => problemsPanel(data.checks, context),
		log: () => logPanel(logFilter === undefined ? data.log : data.log.filter((line) => line.workspace === logFilter), logFilter === undefined, "No output yet.", context),
		changes: () => changesPanel(data.changes, context),
		coverage: () => coveragePanel(data.checks, context),
	};
	return panels[view]();
}
