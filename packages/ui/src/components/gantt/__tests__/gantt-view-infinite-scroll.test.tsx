// @vitest-environment jsdom
// Infinite scroll grows the timeline's range only on a user's gesture: wheeling past either edge (or scrolling near
// it right after one) extends the range that way; a zoom wheel (Ctrl), a programmatic scroll, or a pane with nothing
// to scroll leaves it alone.
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Gantt } from "../gantt";
import { GanttView } from "../gantt-view";
import { GanttTestProviders, stubGanttBrowserApis, TEST_CLOCK, TEST_EVENTS, TEST_RESOURCES, TEST_TIME_ZONE, utc } from "@workspace/ui/testing/gantt-testing";

/** The laid-out timeline: an axis four times as wide as the pane showing it. */
const AXIS_PX = 2000;
const PANE_PX = 500;

beforeEach((): void => {
	stubGanttBrowserApis();
});

afterEach((): void => {
	cleanup();
	vi.unstubAllGlobals();
});

function renderGantt(): HTMLElement {
	const { container } = render(
		<Gantt
			defaultEvents={TEST_EVENTS}
			resources={TEST_RESOURCES}
			defaultScale="week"
			defaultDate={utc(2026, 2, 10)}
			timeZone={TEST_TIME_ZONE}
			clock={TEST_CLOCK}
			infiniteScroll>
			<GanttView />
		</Gantt>,
		{ wrapper: GanttTestProviders },
	);
	const viewport = container.querySelector<HTMLElement>("[data-gantt-axis]")?.closest<HTMLElement>("[data-slot=scroll-area-viewport]");
	if (viewport === null || viewport === undefined) {
		throw new Error("no timeline viewport");
	}
	return viewport;
}

/** The same timeline in a right-to-left page, which the viewport inherits. */
function renderGanttRtl(): HTMLElement {
	document.documentElement.dir = "rtl";
	document.documentElement.style.direction = "rtl";
	try {
		return renderGantt();
	} finally {
		document.documentElement.removeAttribute("dir");
		document.documentElement.style.removeProperty("direction");
	}
}

/** Gives the viewport the layout jsdom cannot: its scroll width, its own width, and the axis's width. */
function layOut(viewport: HTMLElement, scrollWidth: number): void {
	Object.defineProperty(viewport, "scrollWidth", { configurable: true, get: (): number => scrollWidth });
	Object.defineProperty(viewport, "clientWidth", { configurable: true, get: (): number => PANE_PX });
	const axis = viewport.querySelector<HTMLElement>("[data-gantt-axis]");
	if (axis !== null) {
		Object.defineProperty(axis, "offsetWidth", { configurable: true, get: (): number => scrollWidth });
	}
}

/** The axis's current range, as `[start, end]` epoch milliseconds. */
function range(viewport: HTMLElement): readonly [number, number] {
	const axis = viewport.querySelector<HTMLElement>("[data-gantt-axis]");
	return [Number(axis?.dataset.ganttRangeStart), Number(axis?.dataset.ganttRangeEnd)];
}

function wheel(viewport: HTMLElement, deltaX: number, ctrlKey = false): void {
	act((): void => {
		fireEvent.wheel(viewport, { deltaX, ctrlKey });
	});
}

describe("GanttView infinite scroll", (): void => {
	it("extends the range back when wheeled past the start, and forward past the end", (): void => {
		const viewport = renderGantt();
		layOut(viewport, AXIS_PX);
		const [startBefore] = range(viewport);

		viewport.scrollLeft = 0;
		wheel(viewport, -40);
		const [startAfter] = range(viewport);
		expect(startAfter).toBeLessThan(startBefore);

		layOut(viewport, AXIS_PX);
		const [, endBefore] = range(viewport);
		viewport.scrollLeft = AXIS_PX - PANE_PX;
		wheel(viewport, 40);
		const [, endAfter] = range(viewport);
		expect(endAfter).toBeGreaterThan(endBefore);
	});

	it("leaves the range alone for a zoom wheel, a vertical wheel, or a pane with nothing to scroll", (): void => {
		const viewport = renderGantt();
		layOut(viewport, AXIS_PX);
		const before = range(viewport);

		viewport.scrollLeft = 0;
		wheel(viewport, -40, true);
		wheel(viewport, 0);
		viewport.scrollLeft = PANE_PX;
		wheel(viewport, -40);
		wheel(viewport, 40);
		layOut(viewport, PANE_PX);
		wheel(viewport, -40);

		expect(range(viewport)).toEqual(before);
	});

	it("extends on a scroll near an edge only right after the user's own gesture", (): void => {
		const viewport = renderGantt();
		layOut(viewport, AXIS_PX);
		const [startBefore] = range(viewport);

		// A programmatic scroll to the edge: no gesture, no growth.
		viewport.scrollLeft = 1;
		act((): void => {
			fireEvent.scroll(viewport);
		});
		const [startAfterProgrammatic] = range(viewport);
		expect(startAfterProgrammatic).toBe(startBefore);

		// The user wheels vertically (a gesture), then the scroll lands near the start.
		wheel(viewport, 0);
		act((): void => {
			fireEvent.scroll(viewport);
		});
		const [startAfterGesture] = range(viewport);
		expect(startAfterGesture).toBeLessThan(startBefore);
	});

	it("extends forward on a scroll near the end after a gesture, and mirrors the wheel right to left", (): void => {
		const viewport = renderGantt();
		layOut(viewport, AXIS_PX);
		const [, endBefore] = range(viewport);
		wheel(viewport, 0);
		viewport.scrollLeft = AXIS_PX - PANE_PX - 1;
		act((): void => {
			fireEvent.scroll(viewport);
		});
		const [, endAfter] = range(viewport);
		expect(endAfter).toBeGreaterThan(endBefore);
		cleanup();

		const mirrored = renderGanttRtl();
		layOut(mirrored, AXIS_PX);
		const [startBefore] = range(mirrored);
		mirrored.scrollLeft = 0;
		// Right to left, a positive delta heads for the start.
		wheel(mirrored, 40);
		const [startAfter] = range(mirrored);
		expect(startAfter).toBeLessThan(startBefore);
	});
});
