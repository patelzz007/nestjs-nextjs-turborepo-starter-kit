// @vitest-environment jsdom
// The view's render options turned the quiet way. With native scrollbars the timeline scrolls in a plain viewport and
// no custom rail is drawn; without a now indicator, grid lines, dependency lines or off-screen chips, none of them are
// drawn; a fixed tree panel has no splitter. When rows can be reordered, the add-task row leaves room for the grip.
import { cleanup, render } from "@testing-library/react";
import { LIST_SLOT_INDEX } from "@workspace/shared";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Gantt, type GanttSummaryProps } from "../gantt";
import { GanttView } from "../gantt-view";
import { GanttTestProviders, stubGanttBrowserApis, TEST_CLOCK, TEST_EVENTS, TEST_RESOURCES, TEST_TIME_ZONE, utc } from "@workspace/ui/testing/gantt-testing";

const PANE_PX = 700;
const PANE_HEIGHT_PX = 400;

beforeEach((): void => {
	stubGanttBrowserApis();
	vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({ x: 0, y: 0, width: PANE_PX, height: PANE_HEIGHT_PX }));
});

afterEach((): void => {
	cleanup();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

type GanttProps = Partial<React.ComponentProps<typeof Gantt>>;

function renderGantt(props: GanttProps): void {
	render(
		<Gantt
			defaultEvents={TEST_EVENTS}
			resources={TEST_RESOURCES}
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

function allowRootTask(): boolean {
	return true;
}

/** The consumer's reorder is not under test here; its presence turns the grip on. */
function acceptReorder(): undefined {
	return undefined;
}

describe("GanttView render options", (): void => {
	it("scrolls natively and draws no now mark, grid, dependency lines, off-screen chips or splitter when turned off", (): void => {
		renderGantt({
			scrollbars: "native",
			nowIndicator: false,
			timelineLines: "none",
			dependencyLines: false,
			offscreenIndicators: false,
			treePanel: { resizable: false },
		});
		expect(document.querySelector("[data-gantt-native-scroll]")).not.toBeNull();
		expect(document.querySelector("[data-slot=gantt-timeline-scrollbar-rail]")).toBeNull();
		expect(document.querySelector("[data-slot=gantt-grid-line][data-axis=vertical]")).toBeNull();
		expect(document.querySelector("[data-slot=gantt-now-indicator]")).toBeNull();
		expect(document.querySelector("[data-slot=gantt-now-dot]")).toBeNull();
		expect(document.querySelector("[role=slider][aria-orientation=horizontal]")).toBeNull();
	});

	it("leaves room for the reorder grip in the add-task row", (): void => {
		renderGantt({ displayCreateTaskHint: true, onCreateTask: allowRootTask, onResourceReorder: acceptReorder });
		const createRow = document.querySelector("[data-slot=gantt-create-task]");
		expect(createRow?.querySelector(".w-3\\.5")).not.toBeNull();
	});

	it("draws a parent's rollup without a progress bar when no child reports progress", (): void => {
		renderGantt({ defaultEvents: TEST_EVENTS.map(({ progress: _progress, ...event }) => event) });
		const summary = document.querySelector("[data-slot=gantt-summary]");
		expect(summary).not.toBeNull();
		expect(summary?.querySelector("[data-slot=gantt-summary-progress]")).toBeNull();
	});

	it("hands the parent's rollup window to a custom summary renderer", (): void => {
		const renderSummary = vi.fn<(props: GanttSummaryProps) => React.ReactNode>((props: GanttSummaryProps) => (
			<span data-testid="custom-summary">{`${props.resource.id} ${String(props.progress)}`}</span>
		));
		renderGantt({ renderSummary });
		expect(document.querySelector("[data-testid=custom-summary]")?.textContent).toBe("design 25");
		const summaryProps = renderSummary.mock.lastCall?.[LIST_SLOT_INDEX.first];
		expect(summaryProps?.start).toBeInstanceOf(Date);
		expect(summaryProps?.end).toBeInstanceOf(Date);
	});
});
