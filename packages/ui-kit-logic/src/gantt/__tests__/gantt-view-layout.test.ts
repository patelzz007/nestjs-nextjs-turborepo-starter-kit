// @vitest-environment node
import { describe, expect, it } from "vitest";

import { LIST_SLOT_INDEX } from "@workspace/shared";
import { GANTT_LABELS_EN } from "../gantt-i18n";
import { buildEventIndex, MS_PER_DAY } from "../gantt-lib";
import type { GanttEvent, GanttResource, GanttScale, GanttSegment } from "../gantt-types";
import { z } from "zod";
import {
	applyDraftLane,
	buildDependencyEdges,
	buildDescendantIds,
	buildRowBars,
	buildTimelineAxis,
	buildTimelineRows,
	clampTreeToContainer,
	collectDependencySources,
	computeGroupBoundaries,
	computeRowOffsets,
	computeRowWindow,
	computeSubtreeProgress,
	computeUnitFractions,
	fractionOfRange,
	hasUniformUnits,
	laneBlockRem,
	laneOfOccurrence,
	laneTopRem,
	lowestFreeLane,
	resolveCenterTarget,
	resolveHintStop,
	resolveLabelPlacement,
	rowBarMetrics,
	segmentPlacement,
	type RowBarsInput,
	type TimelineAxisInput,
	type TimelineUnit,
} from "../gantt-view-layout";

const UTC = "UTC";
const EN = GANTT_LABELS_EN;

function at(year: number, monthIndex: number, day: number, hour = 0): Date {
	return new Date(Date.UTC(year, monthIndex, day, hour));
}

const TREE: readonly GanttResource[] = [
	{
		id: "g",
		title: "Group",
		baselineStart: at(2026, 2, 9),
		baselineEnd: at(2026, 2, 12),
		children: [
			{ id: "a", title: "A" },
			{ id: "b", title: "B" },
		],
	},
	{ id: "c", title: "C" },
];

const EVENTS: readonly GanttEvent[] = [
	{ id: "e1", title: "One", start: at(2026, 2, 9), end: at(2026, 2, 11), resourceId: "a", progress: 100, baselineStart: at(2026, 2, 9), baselineEnd: at(2026, 2, 10) },
	{ id: "e2", title: "Two", start: at(2026, 2, 10), end: at(2026, 2, 12), resourceId: "a", dependencies: ["e1"] },
	{ id: "e3", title: "Three", start: at(2026, 2, 11), end: at(2026, 2, 13), resourceId: "b", progress: 0, dependencies: ["e1", "missing"] },
];

const WEEK = { start: at(2026, 2, 8), end: at(2026, 2, 15) };

function axisInput(extra: Partial<TimelineAxisInput>): TimelineAxisInput {
	return { scale: "week", interval: 60, range: WEEK, timeZone: UTC, weekStartsOn: 0, formats: EN.formats, labels: EN, offDays: undefined, todayKey: "2026-03-10", ...extra };
}

function barsInput(extra: Partial<RowBarsInput> = {}): RowBarsInput {
	const rows = buildTimelineRows(TREE, new Set());
	const descendantIds = buildDescendantIds(TREE);
	return {
		rows,
		occurrences: buildEventIndex(EVENTS, WEEK, { timeZone: UTC }).occurrences,
		events: EVENTS,
		range: WEEK,
		geometry: { laneHeightRem: 1.25, laneGapRem: 0.25, rowPaddingRem: 0.5, minRowRem: 2.5 },
		scheduleMode: "multiple",
		summaryBars: true,
		baselineBars: true,
		descendantIds,
		subtreeProgress: computeSubtreeProgress(rows, EVENTS, descendantIds),
		previousLanes: new Map(),
		eventsLabel: EN.events,
		...extra,
	};
}

describe("buildTimelineAxis", (): void => {
	it("builds week units with today and weekend marks, grouped by week", (): void => {
		const axis = buildTimelineAxis(axisInput({}));
		expect(axis.units.map((unit: TimelineUnit): string => unit.label)).toEqual(["Sun 8", "Mon 9", "Tue 10", "Wed 11", "Thu 12", "Fri 13", "Sat 14"]);
		expect(axis.units.filter((unit: TimelineUnit): boolean => unit.isToday).map((unit: TimelineUnit): string => unit.key)).toEqual(["2026-03-10"]);
		expect(axis.units.filter((unit: TimelineUnit): boolean => unit.isOff)).toHaveLength(2);
		expect(axis.groups).toEqual([{ key: "w-2026-03-08", label: "W11 Mar 8 – 14", span: 7 }]);
		expect(axis.unitWidthRem).toBe(10);
	});

	it("builds day units per interval, with a fine label format", (): void => {
		const axis = buildTimelineAxis(axisInput({ scale: "day", interval: 90, range: { start: at(2026, 2, 10), end: at(2026, 2, 11) } }));
		expect(axis.units).toHaveLength(16);
		expect(axis.units[LIST_SLOT_INDEX.second]?.label).toBe("1:30");
		expect(axis.groups[LIST_SLOT_INDEX.first]?.label).toBe("Tuesday, March 10, 2026");
		expect(axis.unitWidthRem).toBe(7.5);
	});

	it("builds quarter weeks grouped by month and year months grouped by quarter", (): void => {
		const quarter = buildTimelineAxis(axisInput({ scale: "quarter", range: { start: at(2025, 11, 28), end: at(2026, 3, 5) } }));
		expect(quarter.units[LIST_SLOT_INDEX.first]?.label).toBe("Dec 28");
		expect(quarter.groups.map((group: { readonly label: string }): string => group.label)).toEqual(["December", "January", "February", "March"]);
		const year = buildTimelineAxis(axisInput({ scale: "year", range: { start: at(2026, 0, 1), end: at(2027, 0, 1) }, unitWidths: { year: 3 } }));
		expect(year.units).toHaveLength(12);
		expect(year.groups).toHaveLength(4);
		expect(year.unitWidthRem).toBe(3);
		expect(year.units.find((unit: TimelineUnit): boolean => unit.isToday)?.label).toBe("Mar");
		expect(hasUniformUnits(year.units)).toBe(false);
	});

	it("labels whole-hour day units with the plain time format, and gives a year axis its default unit width", (): void => {
		const hourly = buildTimelineAxis(axisInput({ scale: "day", interval: 60, range: { start: at(2026, 2, 10), end: at(2026, 2, 11) } }));
		expect(hourly.units[LIST_SLOT_INDEX.second]?.label).toBe("1 AM");

		const year = buildTimelineAxis(axisInput({ scale: "year", range: { start: at(2026, 0, 1), end: at(2027, 0, 1) } }));
		expect(year.unitWidthRem).toBeGreaterThan(0);
	});

	it("draws no group boundaries over units that weigh nothing", (): void => {
		const flat = { key: "x", label: "x", ms: 0, weight: 0, isToday: false, isOff: false };
		expect(computeGroupBoundaries([{ key: "g", label: "g", span: 0 }], [flat])).toEqual([]);
	});

	it("computes fractions, group boundaries and the hint stop", (): void => {
		const axis = buildTimelineAxis(axisInput({ scale: "month", range: { start: at(2026, 2, 1), end: at(2026, 3, 1) } }));
		const fractions = computeUnitFractions(axis.units);
		expect(fractions).toHaveLength(31);
		expect(computeGroupBoundaries(axis.groups, axis.units).length).toBe(axis.groups.length - 1);
		expect(resolveHintStop(fractions, 0.01)?.index).toBe(0);
		expect(resolveHintStop(fractions, 2)?.index).toBe(30);
		expect(resolveHintStop([], 0.5)).toBeNull();
		expect(computeUnitFractions([])).toEqual([]);
	});
});

describe("tree rows", (): void => {
	it("walks depth-first and skips collapsed children", (): void => {
		expect(
			buildTimelineRows(TREE, new Set()).map((row: { readonly resource: GanttResource; readonly depth: number }): string => `${row.resource.id}@${String(row.depth)}`),
		).toEqual(["g@0", "a@1", "b@1", "c@0"]);
		expect(buildTimelineRows(TREE, new Set(["g"])).map((row: { readonly resource: GanttResource }): string => row.resource.id)).toEqual(["g", "c"]);
	});

	it("rolls up duration-weighted progress per group", (): void => {
		const rows = buildTimelineRows(TREE, new Set());
		expect(computeSubtreeProgress(rows, EVENTS, buildDescendantIds(TREE)).get("g")).toBe(33);
	});
});

describe("buildRowBars", (): void => {
	it("packs lanes, sizes rows and rides baselines on their bar's lane", (): void => {
		const { bars, lanes } = buildRowBars(barsInput());
		const a = bars.get("a");
		expect(a?.laneCount).toBe(2);
		expect(a?.segments.map((segment: GanttSegment): number | undefined => segment.column)).toEqual([0, 1]);
		expect(a?.heightRem).toBe(Math.max(2.5, laneBlockRem(2, 1.25, 0.25) + 1));
		expect(a?.baselines[LIST_SLOT_INDEX.first]?.lane).toBe(0);
		expect(a?.baselines[LIST_SLOT_INDEX.first]?.variance).toBe("late");
		expect(a?.extent?.label).toBe("2 events");
		expect(lanes.size).toBe(EVENTS.length);
	});

	it("summarises a group's subtree and its own planned band", (): void => {
		const { bars } = buildRowBars(barsInput());
		const group = bars.get("g");
		expect(group?.summary).toEqual({ from: 1 / 7, to: 5 / 7, progress: 33 });
		expect(group?.rowBaseline?.variance).toBe("late");
		expect(group?.extent?.label).toBe("Group");
		expect(bars.get("c")?.extent).toBeNull();
	});

	it("honours summaryBars / baselineBars off and single mode", (): void => {
		const { bars } = buildRowBars(barsInput({ summaryBars: false, baselineBars: false, scheduleMode: "single" }));
		expect(bars.get("g")?.summary).toBeNull();
		expect(bars.get("a")?.baselines).toEqual([]);
		expect(bars.get("a")?.laneCount).toBe(1);
	});

	it("reserves a lane for a drag-create draft without moving the row's band", (): void => {
		const { bars } = buildRowBars(barsInput());
		const drafted = applyDraftLane(bars, { resourceId: "c", startMs: at(2026, 2, 9).getTime(), endMs: at(2026, 2, 10).getTime() }, { laneHeightRem: 1.25, laneGapRem: 0.25 });
		expect(drafted.get("c")?.draftLane).toBe(0);
		expect(drafted.get("a")).toBe(bars.get("a"));
		const stacked = applyDraftLane(bars, { resourceId: "a", startMs: at(2026, 2, 10).getTime(), endMs: at(2026, 2, 11).getTime() }, { laneHeightRem: 1.25, laneGapRem: 0.25 });
		expect(stacked.get("a")?.draftLane).toBe(2);
		expect(stacked.get("a")?.laneOffsetRem).toBe(bars.get("a")?.laneOffsetRem);
		expect(applyDraftLane(bars, null, { laneHeightRem: 1, laneGapRem: 0 })).toBe(bars);
		expect(applyDraftLane(bars, { resourceId: "zz", startMs: 0, endMs: 1 }, { laneHeightRem: 1, laneGapRem: 0 })).toBe(bars);
	});
});

describe("buildRowBars at its edges", (): void => {
	/** A group with a plan but no work yet, a member with an unplanned task, a planned milestone and a repeating stand-up. */
	const EDGE_TREE: readonly GanttResource[] = [
		{ id: "h", title: "Planned only", baselineStart: at(2026, 2, 9), baselineEnd: at(2026, 2, 11), children: [{ id: "x", title: "X" }] },
		{ id: "p", title: "Pending", children: [{ id: "y", title: "Y" }] },
		{ id: "m", title: "Milestone", baselineStart: at(2026, 2, 15), baselineEnd: at(2026, 2, 15) },
		{ id: "s", title: "Stand-up" },
	];
	const EDGE_EVENTS: readonly GanttEvent[] = [
		{ id: "loose", title: "No row", start: at(2026, 2, 9), end: at(2026, 2, 10) },
		{ id: "y1", title: "Unscored", start: at(2026, 2, 9), end: at(2026, 2, 10), resourceId: "y" },
		{ id: "s1", title: "Stand-up", start: at(2026, 2, 9, 9), end: at(2026, 2, 9, 10), resourceId: "s", recurrence: "FREQ=DAILY;COUNT=3" },
		{ id: "after", title: "After stand-up", start: at(2026, 2, 12), end: at(2026, 2, 13), resourceId: "y", dependencies: ["s1"] },
	];

	function edgeInput(extra: Partial<RowBarsInput> = {}): RowBarsInput {
		const rows = buildTimelineRows(EDGE_TREE, new Set());
		const descendantIds = buildDescendantIds(EDGE_TREE);
		return {
			...barsInput(),
			rows,
			occurrences: buildEventIndex(EDGE_EVENTS, WEEK, { timeZone: UTC }).occurrences,
			events: EDGE_EVENTS,
			descendantIds,
			subtreeProgress: computeSubtreeProgress(rows, EDGE_EVENTS, descendantIds),
			...extra,
		};
	}

	it("rolls up no progress for a group without work or without a scored task, and ignores a task in no row", (): void => {
		const rows = buildTimelineRows(EDGE_TREE, new Set());
		const progress = computeSubtreeProgress(rows, EDGE_EVENTS, buildDescendantIds(EDGE_TREE));

		expect(progress.get("h")).toBeNull();
		expect(progress.get("p")).toBeNull();
	});

	it("draws a group's plan with no variance until work lands, and keeps a planned milestone on the range's edge", (): void => {
		const { bars } = buildRowBars(edgeInput());

		expect(bars.get("h")?.rowBaseline).toMatchObject({ variance: null });
		expect(bars.get("m")?.rowBaseline?.baseline.milestone).toBe(true);
		expect(bars.get("h")?.summary).toBeNull();
		expect(bars.get("h")?.extent).toBeNull();
	});

	it("puts a drag-create draft on the only lane of a single-lane schedule", (): void => {
		const { bars } = buildRowBars(edgeInput({ scheduleMode: "single" }));

		const drafted = applyDraftLane(bars, { resourceId: "y", startMs: at(2026, 2, 9).getTime(), endMs: at(2026, 2, 10).getTime() }, { laneHeightRem: 1, laneGapRem: 0 });

		expect(drafted.get("y")?.draftLane).toBe(0);
	});

	it("draws no arrow from a repeating task, which has no single bar to anchor to", (): void => {
		const input = edgeInput();
		const { bars } = buildRowBars(input);

		const { edges } = buildDependencyEdges({ rows: input.rows, bars, range: WEEK, trackRemWidth: 70, geometry: input.geometry });

		expect(edges).toEqual([]);
	});
});

describe("dependencies", (): void => {
	it("anchors arrows to visible bars and skips unknown ids", (): void => {
		const input = barsInput();
		const { bars } = buildRowBars(input);
		const { edges, totalRem } = buildDependencyEdges({ rows: input.rows, bars, range: WEEK, trackRemWidth: 70, geometry: input.geometry });
		expect(edges.map((edge: { readonly key: string }): string => edge.key)).toEqual(["e1->e2", "e1->e3"]);
		expect(edges[LIST_SLOT_INDEX.first]?.fromX).toBe(30);
		expect(totalRem).toBeGreaterThan(0);
		expect(buildDependencyEdges({ rows: input.rows, bars, range: { start: WEEK.start, end: WEEK.start }, trackRemWidth: 70, geometry: input.geometry }).edges).toEqual([]);
		expect([...collectDependencySources(EVENTS)]).toEqual(["e1", "missing"]);
	});
});

describe("geometry helpers", (): void => {
	it("computes lane pitch, free lanes and fractions", (): void => {
		expect(laneTopRem(0.5, 2, 1, 0.25)).toBe(3);
		const { bars } = buildRowBars(barsInput());
		expect(lowestFreeLane(bars.get("a")?.segments ?? [], at(2026, 2, 10).getTime(), at(2026, 2, 10, 1).getTime())).toBe(2);
		expect(fractionOfRange(at(2026, 2, 11, 12).getTime(), WEEK.start.getTime(), WEEK.end.getTime())).toBe(0.5);
		expect(fractionOfRange(1, 5, 5)).toBe(0);
	});

	it("places labels inside, after or before the bar", (): void => {
		const base = { isMilestone: false, from: 0.1, to: 0.3, barRemWidth: 20, autoLabelMinRem: 7 };
		expect(resolveLabelPlacement({ ...base, mode: "inside" })).toBe("inside");
		expect(resolveLabelPlacement({ ...base, mode: "auto", barRemWidth: 3 })).toBe("after");
		expect(resolveLabelPlacement({ ...base, mode: "outside", to: 0.95 })).toBe("before");
		expect(resolveLabelPlacement({ ...base, mode: "outside", from: 0, to: 1 })).toBe("inside");
		expect(resolveLabelPlacement({ ...base, mode: "inside", isMilestone: true })).toBe("after");
	});

	it("places a packed segment by its window and lane, and an unpacked one at the start on lane 0", (): void => {
		const { bars } = buildRowBars(barsInput());
		const segment =
			[...bars.values()].flatMap((rowBars) => rowBars.segments).find((candidate) => (candidate.column ?? 0) > 0) ??
			[...bars.values()].flatMap((rowBars) => rowBars.segments).at(LIST_SLOT_INDEX.first);
		if (segment === undefined) {
			throw new Error("no segment built");
		}

		expect(segmentPlacement(segment)).toEqual({ startMin: segment.startMin, endMin: segment.endMin, lane: segment.column });
		const unpacked = { ...segment, startMin: undefined, endMin: undefined, column: undefined };
		expect(segmentPlacement(unpacked)).toEqual({ startMin: 0, endMin: 0, lane: 0 });

		expect(laneOfOccurrence([segment], segment.occurrence.key)).toBe(segment.column);
		expect(laneOfOccurrence([segment], "missing")).toBe(0);
	});

	it("reads a row's height and band from its bars, and the minimum row height for a row without any", (): void => {
		const { bars } = buildRowBars(barsInput());
		const [built] = [...bars];
		if (built === undefined) {
			throw new Error("no bars built");
		}
		const [resourceId, rowBars] = built;
		const minRowRem = 2.5;

		expect(rowBarMetrics(bars, resourceId, minRowRem)).toEqual({ heightRem: rowBars.heightRem, bandRem: rowBars.bandRem });
		expect(rowBarMetrics(bars, "missing", minRowRem)).toEqual({ heightRem: minRowRem, bandRem: minRowRem });
	});

	it("windows rows around the viewport", (): void => {
		const offsets = computeRowOffsets([2, 2, 2, 2, 2]);
		expect(offsets).toEqual([0, 2, 4, 6, 8, 10]);
		expect(computeRowWindow(offsets, 3, 2, 0)).toEqual({ start: 1, end: 3 });
		expect(computeRowWindow(offsets, 3, 2, 1)).toEqual({ start: 0, end: 4 });
		expect(computeRowWindow(computeRowOffsets([]), 0, 10, 2)).toEqual({ start: 0, end: 0 });
		expect(computeRowWindow(offsets, 9, 20, 0)).toEqual({ start: 4, end: 5 });
	});

	it("keeps the timeline its minimum width", (): void => {
		expect(clampTreeToContainer(300, 0, 180, 200)).toBe(300);
		expect(clampTreeToContainer(300, 1000, 180, 200)).toBe(300);
		expect(clampTreeToContainer(300, 400, 180, 200)).toBe(199);
		expect(clampTreeToContainer(300, 300, 180, 200)).toBe(99);
	});

	it("resolves the initial centre", (): void => {
		const active = { start: at(2026, 2, 8), end: at(2026, 2, 15) };
		const now = at(2026, 2, 10).getTime();
		expect(resolveCenterTarget("now", 1, now, active)).toBe(now);
		expect(resolveCenterTarget("now", 1, now + 30 * MS_PER_DAY, active)).toBe(1);
		expect(resolveCenterTarget("anchor", 1, now, active)).toBe(1);
		expect(resolveCenterTarget(42, 1, now, active)).toBe(42);
	});
});

describe("plans whose bars fall outside the range", (): void => {
	/** Row "c" with a plan (Mar 9–10) for a task done after the visible week. */
	const outside: GanttEvent = {
		id: "late",
		title: "Late",
		start: at(2026, 2, 20),
		end: at(2026, 2, 21),
		resourceId: "c",
		baselineStart: at(2026, 2, 9),
		baselineEnd: at(2026, 2, 10),
	};

	function lanesOf(events: readonly GanttEvent[], scheduleMode: "single" | "multiple"): readonly number[] | undefined {
		const { bars } = buildRowBars(barsInput({ events, occurrences: buildEventIndex(events, WEEK, { timeZone: UTC }).occurrences, scheduleMode }));
		return bars.get("c")?.baselines.map((baseline) => baseline.lane);
	}

	it("draws an orphan plan on the first lane of an empty row, or of a single-lane one", (): void => {
		expect(lanesOf([outside], "multiple")).toEqual([0]);
		expect(lanesOf([outside, { id: "c1", title: "C1", start: at(2026, 2, 9), end: at(2026, 2, 10), resourceId: "c" }], "single")).toEqual([0]);
	});

	it("puts an orphan plan on the lowest free lane, and leaves it out when every lane is busy", (): void => {
		const early: GanttEvent = { id: "c1", title: "C1", start: at(2026, 2, 12), end: at(2026, 2, 13), resourceId: "c" };
		expect(lanesOf([outside, early], "multiple")).toEqual([0]);
		const overlapping: GanttEvent = { id: "c2", title: "C2", start: at(2026, 2, 9), end: at(2026, 2, 10), resourceId: "c" };
		expect(lanesOf([outside, overlapping], "multiple")).toEqual([]);
	});
});

describe("layout without lookups", (): void => {
	it("rolls up and sizes a group whose descendants were not listed", (): void => {
		const rows = buildTimelineRows(TREE, new Set());
		const empty = new Map<string, string[]>();
		const { bars } = buildRowBars(barsInput({ descendantIds: empty, subtreeProgress: computeSubtreeProgress(rows, EVENTS, empty) }));
		expect(bars.get("g")).toBeDefined();
	});

	it("gives a row with no bars the minimum height when drawing arrows", (): void => {
		const input = barsInput();
		// No bars anywhere: every row takes the minimum height, and there is nothing to connect.
		expect(buildDependencyEdges({ rows: input.rows, bars: new Map(), range: WEEK, trackRemWidth: 70, geometry: input.geometry }).edges).toEqual([]);
	});

	it("refuses an axis scale the types rule out", (): void => {
		expect(() => buildTimelineAxis(axisInput({ scale: z.custom<GanttScale>(() => true).parse("decade") }))).toThrow();
	});
});
