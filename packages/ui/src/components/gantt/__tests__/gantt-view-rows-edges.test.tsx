// @vitest-environment jsdom
// The rows at their edges: a tree row with no checkbox, a consumer's row menu, the schedule hint with only a slot
// click wired (and dropped on the click that ends a drag), row separators (solid and dashed), an outside label beside a
// dependency's source, and a timeline row drawn without bars, with a zero-length slice, or a plan with no variance.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ContextMenuItem } from "@workspace/ui/components/context-menu";
import { UI_KIT_LABELS_EN } from "@workspace/ui/lib/labels/en";
import { Gantt, type GanttTimelineLinesOption } from "../gantt";
import { cancelActiveGanttGestures } from "../gantt-dnd";
import { createGanttStore } from "../gantt-store";
import type { GanttEvent, GanttSegment, GanttSlotInfo } from "../gantt-types";
import { GanttView } from "../gantt-view";
import { buildTimelineRows, type TimelineRow, type TimelineRowBars } from "../gantt-view-layout";
import { GanttTimelineRow, type GanttTimelineRowProps } from "../gantt-view-rows";
import { GanttTestProviders, stubGanttBrowserApis, TEST_CLOCK, TEST_TIME_ZONE, utc } from "@workspace/ui/testing/gantt-testing";

const ALPHA: GanttEvent = { id: "a", title: "Alpha", start: utc(2026, 2, 9), end: utc(2026, 2, 10), allDay: true, resourceId: "r" };
const BETA: GanttEvent = { id: "b", title: "Beta", start: utc(2026, 2, 11), end: utc(2026, 2, 12), allDay: true, resourceId: "s", dependencies: ["a"] };
const RESOURCES = [
	{ id: "r", title: "Row R" },
	{ id: "s", title: "Row S" },
];
const AXIS_RECT = DOMRect.fromRect({ x: 0, y: 0, width: 700, height: 32 });
const RANGE_START_MS = utc(2026, 2, 8).getTime();
const RANGE_END_MS = utc(2026, 2, 15).getTime();
const MIN_ROW_REM = 2.5;

type GanttProps = Partial<React.ComponentProps<typeof Gantt>>;

beforeEach((): void => {
	stubGanttBrowserApis();
	vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function layout(this: Element): DOMRect {
		return this.hasAttribute("data-gantt-axis") ? AXIS_RECT : DOMRect.fromRect({ x: 0, y: 0, width: 700, height: 40 });
	});
});

afterEach((): void => {
	cancelActiveGanttGestures();
	cleanup();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

function renderGantt(props: GanttProps = {}): void {
	render(
		<Gantt
			defaultEvents={[ALPHA, BETA]}
			resources={RESOURCES}
			defaultScale="week"
			defaultDate={utc(2026, 2, 10)}
			timeZone={TEST_TIME_ZONE}
			clock={TEST_CLOCK}
			infiniteScroll={false}
			{...props}>
			<GanttView />
		</Gantt>,
		{ wrapper: GanttTestProviders },
	);
}

function timelineRow(resourceId: string): HTMLElement {
	const row = document.querySelector<HTMLElement>(`[data-gantt-row][data-gantt-resource="${resourceId}"]`);
	if (row === null) {
		throw new Error(`no row ${resourceId}`);
	}
	return row;
}

function rowMenu(): React.ReactNode {
	return <ContextMenuItem>Rename row</ContextMenuItem>;
}

describe("gantt rows at their edges", (): void => {
	it("draws no row checkbox when they are turned off", (): void => {
		renderGantt({ rowCheckboxes: false });

		expect(screen.queryByRole("checkbox", { name: "Row R" })).toBeNull();
	});

	it("opens a consumer's row menu on right click", async (): Promise<void> => {
		renderGantt({ renderResourceMenu: rowMenu });

		const [label] = screen.getAllByText("Row R");
		fireEvent.contextMenu(label ?? document.body);

		expect(await screen.findByRole("menuitem", { name: "Rename row" })).toBeDefined();
	});

	it("offers the schedule hint with only a slot click wired, and drops the click that ends a drag", (): void => {
		const onSlotClick = vi.fn<(info: GanttSlotInfo) => void>();
		renderGantt({ displayScheduleHint: true, onSlotClick });
		const row = timelineRow("s");

		// A bar drag ends; the hint under the pointer takes no click right after it.
		act((): void => {
			fireEvent.pointerDown(screen.getByRole("button", { name: /Alpha/u }), { pointerId: 1, button: 0, clientX: 150, clientY: 20, pointerType: "mouse" });
			fireEvent.pointerMove(window, { pointerId: 1, clientX: 300, clientY: 20 });
			fireEvent.pointerUp(window, { pointerId: 1, clientX: 300, clientY: 20 });
		});
		act((): void => {
			fireEvent.pointerMove(row, { pointerType: "mouse", clientX: 550, clientY: 20 });
		});
		const hint = row.querySelector<HTMLElement>("[data-slot=gantt-schedule-hint-tile]");
		expect(hint).not.toBeNull();
		fireEvent.click(hint ?? row);

		expect(onSlotClick).not.toHaveBeenCalled();
	});

	it("draws row separators solid or dashed", (): void => {
		const dashed: GanttTimelineLinesOption = { horizontal: "dashed" };
		renderGantt({ timelineLines: dashed });

		expect(timelineRow("r").className).toMatch(/border-dashed/u);
		cleanup();

		renderGantt({ timelineLines: "both" });
		expect(timelineRow("r").className).toMatch(/border-b/u);
		expect(timelineRow("r").className).not.toMatch(/border-dashed/u);
	});

	it("sets an outside label further off a bar that starts a dependency line", (): void => {
		renderGantt({ barLabel: "outside" });

		const labels = [...document.querySelectorAll<HTMLElement>("[data-slot=gantt-bar-label][data-placement=after]")];
		expect(labels.some((label: HTMLElement): boolean => label.className.includes("ms-4"))).toBe(true);
	});
});

describe("GanttTimelineRow drawn on its own", (): void => {
	function rowProps(bars: TimelineRowBars | undefined): GanttTimelineRowProps {
		const [row] = buildTimelineRows(RESOURCES, new Set<string>());
		if (row === undefined) {
			throw new Error("no row");
		}
		const timelineRowValue: TimelineRow = row;
		return {
			row: timelineRowValue,
			rowIndex: 0,
			bars,
			rangeStartMs: RANGE_START_MS,
			rangeEndMs: RANGE_END_MS,
			trackWidth: "700px",
			trackRemWidth: 40,
			rowBorder: null,
			isSelected: false,
			resolveStop: (): null => null,
			isPanning: false,
			laneHeightRem: 1.25,
			laneGapRem: 0.25,
			minRowRem: MIN_ROW_REM,
			ghostHeightRem: 1,
			autoLabelMinRem: 4,
			dependencySourceIds: new Set<string>(),
		};
	}

	function host(props: GanttTimelineRowProps): React.JSX.Element {
		return (
			<Gantt defaultEvents={[ALPHA]} resources={RESOURCES} defaultScale="week" defaultDate={utc(2026, 2, 10)} timeZone={TEST_TIME_ZONE} clock={TEST_CLOCK}>
				<GanttTimelineRow {...props} />
			</Gantt>
		);
	}

	it("draws a row with no bars built at the minimum height", (): void => {
		render(host(rowProps(undefined)), { wrapper: GanttTestProviders });

		expect(timelineRow("r").style.height).toBe(`${String(MIN_ROW_REM)}rem`);
	});

	it("skips a zero-length slice of a bar that has length, and marks a plan with no variance", (): void => {
		const { instance } = createGanttStore({
			labels: UI_KIT_LABELS_EN.gantt,
			timeZone: TEST_TIME_ZONE,
			clock: TEST_CLOCK,
			defaultScale: "week",
			defaultDate: utc(2026, 2, 10),
			defaultEvents: [ALPHA],
		});
		const [occurrence] = instance.api.getOccurrences();
		if (occurrence === undefined) {
			throw new Error("no occurrence");
		}
		const slice: GanttSegment = {
			occurrence,
			day: utc(2026, 2, 8),
			isStart: true,
			isEnd: true,
			continuesBefore: false,
			continuesAfter: false,
			startMin: 60,
			endMin: 60,
			column: 0,
		};
		const bars: TimelineRowBars = {
			segments: [slice],
			laneCount: 1,
			baselines: [],
			rowBaseline: { baseline: { start: utc(2026, 2, 9), end: utc(2026, 2, 10), milestone: false }, startMin: 1440, endMin: 2880, variance: null },
			draftLane: null,
			scheduleMode: "multiple",
			heightRem: MIN_ROW_REM,
			laneOffsetRem: 0.5,
			bandRem: MIN_ROW_REM,
			extent: null,
			summary: null,
		};

		render(host(rowProps(bars)), { wrapper: GanttTestProviders });

		expect(screen.queryByRole("button", { name: /Alpha/u })).toBeNull();
		expect(document.querySelector("[data-slot=gantt-row-baseline]")?.hasAttribute("data-variance")).toBe(false);
	});
});
