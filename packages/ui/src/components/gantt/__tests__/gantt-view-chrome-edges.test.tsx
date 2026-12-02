// @vitest-environment jsdom
// The view's chrome at its edges: dependency lines follow a dragged bar at either end (and leave unrelated lines
// alone), a resize draws no consumer layer when only a drag preview is given, and the edge chips are measured from
// the pane (none without a scroll viewport; one per off-screen row, a row without an id or label included).
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Gantt } from "../gantt";
import { cancelActiveGanttGestures } from "../gantt-dnd";
import type { GanttEvent, GanttProposedUpdate, GanttUpdateResult } from "../gantt-types";
import { GanttView } from "../gantt-view";
import { GanttOffscreenChips, measureOffscreenChips } from "../gantt-view-chrome";
import { GanttTestProviders, stubGanttBrowserApis, TEST_CLOCK, TEST_RESOURCES, TEST_TIME_ZONE, utc } from "@workspace/ui/testing/gantt-testing";

const ALPHA: GanttEvent = { id: "a", title: "Alpha", start: utc(2026, 2, 9), end: utc(2026, 2, 10), allDay: true, resourceId: "r" };
const BETA: GanttEvent = { id: "b", title: "Beta", start: utc(2026, 2, 11), end: utc(2026, 2, 12), allDay: true, resourceId: "s", dependencies: ["a"] };
const GAMMA: GanttEvent = { id: "c", title: "Gamma", start: utc(2026, 2, 12), end: utc(2026, 2, 13), allDay: true, resourceId: "t" };
const AXIS_RECT = DOMRect.fromRect({ x: 0, y: 0, width: 700, height: 32 });
const AXIS_PX = 2000;
const PANE_PX = 500;
const ROW_TOP_PX = 100;
const ROW_PX = 40;

type OnUpdate = (update: GanttProposedUpdate) => GanttUpdateResult;

beforeEach((): void => {
	stubGanttBrowserApis();
	vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function layout(this: Element): DOMRect {
		if (this.hasAttribute("data-gantt-axis")) {
			return AXIS_RECT;
		}
		if (this.hasAttribute("data-gantt-row")) {
			return DOMRect.fromRect({ x: 0, y: ROW_TOP_PX, width: 700, height: ROW_PX });
		}
		return DOMRect.fromRect({ x: 0, y: 0, width: 700, height: 400 });
	});
});

afterEach((): void => {
	cancelActiveGanttGestures();
	cleanup();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

function renderLinked(extra: Partial<React.ComponentProps<typeof Gantt>> = {}): void {
	const onEventUpdate = vi.fn<OnUpdate>((): GanttUpdateResult => undefined);
	render(
		<Gantt
			defaultEvents={[ALPHA, BETA, GAMMA]}
			resources={[
				{ id: "r", title: "Row R" },
				{ id: "s", title: "Row S" },
				{ id: "t", title: "Row T" },
			]}
			defaultScale="week"
			defaultDate={utc(2026, 2, 10)}
			timeZone={TEST_TIME_ZONE}
			clock={TEST_CLOCK}
			infiniteScroll={false}
			onEventUpdate={onEventUpdate}
			{...extra}>
			<GanttView />
		</Gantt>,
		{ wrapper: GanttTestProviders },
	);
}

function dragBar(name: RegExp, pointerId: number): void {
	act((): void => {
		fireEvent.pointerDown(screen.getByRole("button", { name }), { pointerId, button: 0, clientX: 150, clientY: 20, pointerType: "mouse" });
		fireEvent.pointerMove(window, { pointerId, clientX: 300, clientY: 20 });
	});
}

function release(pointerId: number): void {
	act((): void => {
		fireEvent.pointerUp(window, { pointerId, clientX: 300, clientY: 20 });
	});
}

function draggedLines(): number {
	return document.querySelectorAll("[data-slot=gantt-dependency][data-dragging]").length;
}

describe("gantt view chrome edges", (): void => {
	it("moves a dependency line with its dragged bar at either end, and leaves it alone for another bar", (): void => {
		renderLinked();
		expect(document.querySelectorAll("[data-slot=gantt-dependency]").length).toBeGreaterThan(0);

		dragBar(/Alpha/u, 1);
		expect(draggedLines()).toBe(1);
		release(1);

		dragBar(/Beta/u, 2);
		expect(draggedLines()).toBe(1);
		release(2);

		dragBar(/Gamma/u, 3);
		expect(draggedLines()).toBe(0);
		release(3);
	});

	it("draws no consumer layer for a resize when only a drag preview is given", (): void => {
		renderLinked({ renderDragPreview: (): React.ReactNode => <span data-testid="preview">moving</span> });
		const handle = screen.getByRole("button", { name: /Alpha/u }).closest("[data-slot=gantt-bar]")?.querySelector("[data-slot=gantt-resize-handle][data-edge=end]");
		if (handle === null || handle === undefined) {
			throw new Error("no end handle");
		}

		act((): void => {
			fireEvent.pointerDown(handle, { pointerId: 4, button: 0, clientX: 200, clientY: 20, pointerType: "mouse" });
			fireEvent.pointerMove(window, { pointerId: 4, clientX: 300, clientY: 20 });
		});

		expect(document.querySelector("[data-slot=gantt-resize-indicator][data-custom]")).toBeNull();
		release(4);
	});
});

describe("GanttOffscreenChips", (): void => {
	/** A pane laid out by hand: a viewport (unless `withViewport` is false) whose axis is four panes wide, and two rows past its end. */
	function ChipsHost({ withViewport }: { readonly withViewport: boolean }): React.JSX.Element {
		const paneRef = React.useRef<HTMLDivElement | null>(null);
		return (
			<Gantt resources={TEST_RESOURCES} defaultScale="week" defaultDate={utc(2026, 2, 10)} timeZone={TEST_TIME_ZONE} clock={TEST_CLOCK}>
				<div ref={paneRef}>
					{withViewport ? (
						<div data-slot="scroll-area-viewport" data-testid="viewport">
							<div data-gantt-axis="" data-testid="axis" />
							<div data-gantt-row="" data-gantt-row-id="build" data-gantt-bar-min="0.9" data-gantt-bar-max="0.95" data-gantt-bar-label="Ship" data-gantt-bar-start-ms="0" />
							<div data-gantt-row="" data-gantt-bar-min="0.8" data-gantt-bar-max="0.85" />
						</div>
					) : null}
					<GanttOffscreenChips paneRef={paneRef} occurrences={[]} refreshKey="k" />
				</div>
			</Gantt>
		);
	}

	it("measures nothing in a pane without a scroll viewport", (): void => {
		render(<ChipsHost withViewport={false} />, { wrapper: GanttTestProviders });

		expect(document.querySelector("[data-slot=gantt-offscreen-chips]")).toBeNull();
	});

	it("draws a chip for every row past the visible end, an unnamed row included", (): void => {
		vi.spyOn(window, "requestAnimationFrame").mockImplementation((frame: FrameRequestCallback): number => {
			frame(0);
			return 0;
		});
		vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(AXIS_PX);
		vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(PANE_PX);
		render(<ChipsHost withViewport />, { wrapper: GanttTestProviders });
		const viewport = screen.getByTestId("viewport");
		const pane = viewport.parentElement;
		if (pane === null) {
			throw new Error("no pane");
		}

		expect(measureOffscreenChips(pane, viewport).map((chip): string => `${chip.side}:${chip.id}:${chip.label}`)).toEqual(["end:build:Ship", "end::"]);
		expect(document.querySelectorAll("[data-slot=gantt-offscreen-chip]")).toHaveLength(2);
	});
});
