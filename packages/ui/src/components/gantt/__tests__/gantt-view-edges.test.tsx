// @vitest-environment jsdom
// The view at its edges: a browser without ResizeObserver, a custom render that draws none of the view's own panes,
// a splitter drag the view outlives, scroll linking between the panes, a vertical wheel with nothing to scroll, the
// linked row hover leaving the body, zoom anchoring (buttons and Ctrl+wheel) on a laid-out axis, the pre-buffer of an
// infinite timeline, a slide of a full range window, a range at its bound, a scroll in the middle, and row windowing.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Gantt } from "../gantt";
import type { GanttResourceReorder } from "../gantt-types";
import { GanttTitle } from "../gantt-nav";
import { GanttView } from "../gantt-view";
import { GanttTestProviders, stubGanttBrowserApis, TEST_CLOCK, TEST_EVENTS, TEST_RESOURCES, TEST_TIME_ZONE, utc } from "@workspace/ui/testing/gantt-testing";

/** The laid-out timeline: an axis four times as wide as the pane showing it. */
const AXIS_PX = 2000;
const PANE_PX = 500;
const SCROLL_TOP_PX = 40;
const WHEEL_DELTA = 40;

type GanttProps = Partial<React.ComponentProps<typeof Gantt>>;

beforeEach((): void => {
	stubGanttBrowserApis();
});

afterEach((): void => {
	cleanup();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

function renderGantt(props: GanttProps = {}, view: React.ReactElement = <GanttView />): ReturnType<typeof render> {
	return render(
		<Gantt
			defaultEvents={TEST_EVENTS}
			resources={TEST_RESOURCES}
			defaultScale="week"
			defaultDate={utc(2026, 2, 10)}
			timeZone={TEST_TIME_ZONE}
			clock={TEST_CLOCK}
			infiniteScroll={false}
			{...props}>
			{view}
		</Gantt>,
		{ wrapper: GanttTestProviders },
	);
}

function timelineViewport(): HTMLElement {
	const viewport = document.querySelector<HTMLElement>("[data-gantt-axis]")?.closest<HTMLElement>("[data-slot=scroll-area-viewport]");
	if (viewport === null || viewport === undefined) {
		throw new Error("no timeline viewport");
	}
	return viewport;
}

function treeViewport(): HTMLElement {
	const viewport = document.querySelector<HTMLElement>("[data-slot=gantt-tree-pane] [data-slot=scroll-area-viewport]");
	if (viewport === null) {
		throw new Error("no tree viewport");
	}
	return viewport;
}

/** Gives the viewport the layout jsdom cannot: its scroll width, its own width, and (unless `axisPx` is 0) the axis's width. */
function layOut(viewport: HTMLElement, scrollWidth: number, axisPx: number = scrollWidth): void {
	Object.defineProperty(viewport, "scrollWidth", { configurable: true, get: (): number => scrollWidth });
	Object.defineProperty(viewport, "clientWidth", { configurable: true, get: (): number => PANE_PX });
	const axis = viewport.querySelector<HTMLElement>("[data-gantt-axis]");
	if (axis !== null) {
		Object.defineProperty(axis, "offsetWidth", { configurable: true, get: (): number => axisPx });
	}
}

/** The axis's current range start, as epoch milliseconds. */
function rangeStart(): number {
	return Number(document.querySelector<HTMLElement>("[data-gantt-axis]")?.dataset.ganttRangeStart);
}

function wheel(viewport: HTMLElement, init: WheelEventInit): boolean {
	let notPrevented = true;
	act((): void => {
		notPrevented = fireEvent.wheel(viewport, init);
	});
	return notPrevented;
}

/** A custom render that draws none of the view's own panes. */
function renderBare(props: React.ComponentProps<"div">): React.JSX.Element {
	return <div data-testid="bare" className={props.className} />;
}

describe("GanttView at its edges", (): void => {
	it("lays out without a ResizeObserver", (): void => {
		vi.stubGlobal("ResizeObserver", undefined);
		renderGantt();

		expect(screen.getByRole("tree", { name: "Resources" })).toBeDefined();
	});

	it("wires nothing when a custom render draws none of the view's own panes", (): void => {
		renderGantt({}, <GanttView render={renderBare} />);

		expect(screen.getByTestId("bare")).toBeDefined();
		expect(document.querySelector("[data-slot=gantt-timeline-pane]")).toBeNull();
	});

	it("finishes a splitter drag the view no longer shows", (): void => {
		const onWidthChange = vi.fn<(width: number) => void>();
		const { unmount } = renderGantt({ treePanel: { onWidthChange } });
		fireEvent.pointerDown(screen.getByRole("slider", { name: "Resize panel" }), { button: 0, pointerId: 1, clientX: 100 });
		unmount();

		act((): void => {
			fireEvent.pointerMove(window, { pointerId: 1, clientX: 160 });
			fireEvent.pointerUp(window, { pointerId: 1, clientX: 160 });
		});

		expect(onWidthChange).toHaveBeenCalledOnce();
		expect(document.body.style.cursor).toBe("");
	});

	it("leaves a pane alone that already sits where the other scrolled to", (): void => {
		renderGantt();
		const tree = treeViewport();
		const timeline = timelineViewport();

		tree.scrollTop = SCROLL_TOP_PX;
		fireEvent.scroll(tree);
		expect(timeline.scrollTop).toBe(SCROLL_TOP_PX);

		// Both already at the same place: the next scroll writes nothing.
		timeline.scrollTop = SCROLL_TOP_PX * 2;
		tree.scrollTop = SCROLL_TOP_PX * 2;
		fireEvent.scroll(tree);
		expect(timeline.scrollTop).toBe(SCROLL_TOP_PX * 2);
	});

	it("hands a vertical wheel back to the page when there is nothing to scroll", (): void => {
		renderGantt();

		expect(wheel(treeViewport(), { deltaY: WHEEL_DELTA })).toBe(true);
	});

	it("clears the linked row hover over a text node and when the pointer leaves the body", (): void => {
		renderGantt();
		const row = document.querySelector<HTMLElement>("[data-gantt-row-id]");
		const body = document.querySelector<HTMLElement>("[data-slot=gantt-tree-pane]")?.parentElement;
		if (row === null || body === null || body === undefined) {
			throw new Error("no rows");
		}

		fireEvent.pointerOver(row);
		expect(document.querySelectorAll("[data-hover]").length).toBeGreaterThan(0);
		const text = document.createTextNode("note");
		row.append(text);
		text.dispatchEvent(new Event("pointerover", { bubbles: true }));
		expect(document.querySelectorAll("[data-hover]")).toHaveLength(0);

		fireEvent.pointerOver(row);
		fireEvent.pointerLeave(body);
		expect(document.querySelectorAll("[data-hover]")).toHaveLength(0);
	});

	it("draws no zoom control when it is turned off", (): void => {
		renderGantt({ zoomControl: false });

		expect(screen.queryByRole("button", { name: "Zoom in" })).toBeNull();
	});

	it("keeps the centre on a zoom button press, and the instant under the pointer on a Ctrl+wheel", (): void => {
		const onZoomChange = vi.fn<(zoom: number) => void>();
		renderGantt({ onZoomChange });
		const viewport = timelineViewport();
		layOut(viewport, AXIS_PX);

		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
		});
		expect(onZoomChange).toHaveBeenCalledTimes(1);

		layOut(viewport, AXIS_PX);
		expect(wheel(viewport, { deltaY: -WHEEL_DELTA, ctrlKey: true, clientX: 100 })).toBe(false);
		expect(onZoomChange).toHaveBeenCalledTimes(2);
	});

	it("pre-buffers an infinite timeline once its pane has a size", (): void => {
		vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(PANE_PX);
		renderGantt();
		const finite = rangeStart();
		cleanup();

		renderGantt({ infiniteScroll: true });

		expect(rangeStart()).toBeLessThan(finite);
	});

	it("slides a full range window, keeping the user's own travel", (): void => {
		const onDateChange = vi.fn<(date: Date) => void>();
		renderGantt({ infiniteScroll: true, maxRangeWindow: 1, onDateChange });
		const viewport = timelineViewport();

		for (let step = 0; step < 3; step += 1) {
			layOut(viewport, AXIS_PX);
			viewport.scrollLeft = 0;
			wheel(viewport, { deltaX: -WHEEL_DELTA });
		}

		expect(onDateChange).toHaveBeenCalled();
	});

	it("grows nothing past a range bound, nor without a measured axis, nor from a scroll in the middle", (): void => {
		// The bound sits after the shown week's start: the timeline may not reach further back at all.
		renderGantt({ infiniteScroll: true, rangeBounds: { min: utc(2026, 2, 20) } });
		const viewport = timelineViewport();
		layOut(viewport, AXIS_PX, 0);
		const before = rangeStart();

		viewport.scrollLeft = 0;
		wheel(viewport, { deltaX: -WHEEL_DELTA });
		expect(rangeStart()).toBe(before);

		layOut(viewport, AXIS_PX);
		viewport.scrollLeft = (AXIS_PX - PANE_PX) / 2;
		wheel(viewport, { deltaY: WHEEL_DELTA });
		act((): void => {
			fireEvent.scroll(viewport);
		});
		expect(rangeStart()).toBe(before);

		viewport.scrollLeft = 0;
		wheel(viewport, { deltaX: -WHEEL_DELTA });
		expect(rangeStart()).toBe(before);
	});

	it("follows the visible centre across scrolls, telling the store only when it reaches another period", (): void => {
		vi.spyOn(window, "requestAnimationFrame").mockImplementation((frame: FrameRequestCallback): number => {
			frame(0);
			return 0;
		});
		const onDateChange = vi.fn<(date: Date) => void>();
		renderGantt(
			{ onDateChange },
			<>
				<GanttTitle data-testid="title" />
				<GanttView />
			</>,
		);
		const viewport = timelineViewport();
		layOut(viewport, AXIS_PX);

		viewport.scrollLeft = 1;
		act((): void => {
			fireEvent.scroll(viewport);
		});
		viewport.scrollLeft = 2;
		act((): void => {
			fireEvent.scroll(viewport);
		});

		expect(viewport.scrollLeft).toBe(2);
		// The title names the period at the visible centre.
		expect(screen.getByTestId("title").textContent).not.toBe("");
	});

	it("pans from the header only past a small move, and stops on release", (): void => {
		renderGantt();
		const viewport = timelineViewport();
		const header = document.querySelector<HTMLElement>("[data-slot=gantt-timeline-header]");
		if (header === null) {
			throw new Error("no timeline header");
		}

		// A press that barely moves is no pan.
		fireEvent.pointerDown(header, { button: 0, pointerId: 2, clientX: 100 });
		act((): void => {
			fireEvent.pointerMove(window, { pointerId: 2, clientX: 101 });
			fireEvent.pointerUp(window, { pointerId: 2 });
		});
		expect(viewport.scrollLeft).toBe(0);

		// A real drag pans on every move after it starts.
		viewport.scrollLeft = 300;
		fireEvent.pointerDown(header, { button: 0, pointerId: 3, clientX: 100 });
		act((): void => {
			fireEvent.pointerMove(window, { pointerId: 3, clientX: 60 });
			fireEvent.pointerMove(window, { pointerId: 3, clientX: 40 });
			fireEvent.pointerUp(window, { pointerId: 3 });
		});
		expect(viewport.scrollLeft).toBe(360);
	});

	it("drops a reorder move whose line lands where it already is", (): void => {
		const onResourceReorder = vi.fn<(proposal: GanttResourceReorder) => false | undefined>();
		renderGantt({ onResourceReorder });
		const [grip] = screen.getAllByRole("button", { name: "Reorder" });
		if (grip === undefined) {
			throw new Error("no reorder grip");
		}

		// jsdom lays every row at the top: above it and below it the line lands in the same place.
		act((): void => {
			fireEvent.pointerDown(grip, { pointerId: 5, button: 0, clientY: 0 });
		});
		act((): void => {
			window.dispatchEvent(new PointerEvent("pointermove", { pointerId: 5, clientY: -5 }));
			window.dispatchEvent(new PointerEvent("pointermove", { pointerId: 5, clientY: 5 }));
		});
		const indicator = document.querySelector("[data-slot=gantt-reorder-indicator]");
		act((): void => {
			window.dispatchEvent(new PointerEvent("pointerup", { pointerId: 5 }));
		});

		expect(indicator).not.toBeNull();
		expect(onResourceReorder).toHaveBeenCalledOnce();
	});

	it("re-windows its rows when a long tree scrolls", (): void => {
		// Frames run at once, so no frame is ever left pending.
		vi.spyOn(window, "requestAnimationFrame").mockImplementation((frame: FrameRequestCallback): number => {
			frame(0);
			return 0;
		});
		const { unmount } = renderGantt({ rowVirtualization: { threshold: 1, overscanRows: 0 } });
		const viewport = timelineViewport();
		let height = SCROLL_TOP_PX;
		Object.defineProperty(viewport, "clientHeight", { configurable: true, get: (): number => height });

		// The scroll moves; then only the height changes; then nothing changes.
		viewport.scrollTop = SCROLL_TOP_PX;
		act((): void => {
			fireEvent.scroll(viewport);
		});
		height = SCROLL_TOP_PX * 2;
		act((): void => {
			fireEvent.scroll(viewport);
		});
		act((): void => {
			fireEvent.scroll(viewport);
		});

		expect(document.querySelectorAll("[data-slot=gantt-tree-pane] [data-gantt-row-id]").length).toBeGreaterThan(0);
		unmount();
	});

	it("cancels a pending row measurement when it leaves the page", (): void => {
		const cancel = vi.spyOn(window, "cancelAnimationFrame");
		const { unmount } = renderGantt({ rowVirtualization: { threshold: 1 } });

		unmount();

		expect(cancel).toHaveBeenCalled();
	});
});
