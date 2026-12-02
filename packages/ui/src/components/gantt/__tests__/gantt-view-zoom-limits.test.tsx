// @vitest-environment jsdom
// Zoom at and inside its limits. An uncontrolled Ctrl+wheel zooms and keeps the instant under the pointer. With the
// range pinned to one level, the zoom buttons ask for nothing and a Ctrl+wheel is handed back to the page.
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Gantt, type GanttZoomRange } from "../gantt";
import { GanttView } from "../gantt-view";
import { GanttTestProviders, stubGanttBrowserApis, TEST_CLOCK, TEST_EVENTS, TEST_RESOURCES, TEST_TIME_ZONE, utc } from "@workspace/ui/testing/gantt-testing";

/** Every box lays out 700px wide and 400px tall. */
const LAYOUT_PX = 700;
const LAYOUT_TALL_PX = 400;
const POINTER_X = 300;
const WHEEL_IN = -100;
const PINNED: GanttZoomRange = { min: 1, max: 1 };

function wideLayout(): DOMRect {
	return new DOMRect(0, 0, LAYOUT_PX, LAYOUT_TALL_PX);
}

beforeEach((): void => {
	stubGanttBrowserApis();
	vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(wideLayout);
});

afterEach((): void => {
	cleanup();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

function renderGantt(onZoomChange: (zoom: number) => void, zoomRange?: GanttZoomRange): void {
	render(
		<Gantt
			defaultEvents={TEST_EVENTS}
			resources={TEST_RESOURCES}
			defaultScale="week"
			defaultDate={utc(2026, 2, 10)}
			timeZone={TEST_TIME_ZONE}
			clock={TEST_CLOCK}
			infiniteScroll={false}
			onZoomChange={onZoomChange}
			{...(zoomRange === undefined ? {} : { zoomRange })}>
			<GanttView />
		</Gantt>,
		{ wrapper: GanttTestProviders },
	);
}

function timelineViewport(): HTMLElement {
	const [, viewport] = Array.from(document.querySelectorAll<HTMLElement>("[data-slot=scroll-area-viewport]"));
	if (viewport === undefined) {
		throw new Error("no timeline viewport");
	}
	return viewport;
}

function zoomButtons(): HTMLElement[] {
	return Array.from(document.querySelectorAll<HTMLElement>("[data-slot=gantt-zoom] button"));
}

function ctrlWheel(viewport: HTMLElement): WheelEvent {
	const event = new WheelEvent("wheel", { ctrlKey: true, deltaY: WHEEL_IN, clientX: POINTER_X, bubbles: true, cancelable: true });
	act((): void => {
		viewport.dispatchEvent(event);
	});
	return event;
}

describe("GanttView zoom limits", (): void => {
	it("zooms an uncontrolled timeline on Ctrl+wheel", (): void => {
		const onZoomChange = vi.fn<(zoom: number) => void>();
		renderGantt(onZoomChange);
		expect(ctrlWheel(timelineViewport()).defaultPrevented).toBe(true);
		expect(onZoomChange).toHaveBeenCalledTimes(1);
		expect(onZoomChange.mock.lastCall?.at(0)).toBeGreaterThan(1);
	});

	it("asks for nothing from the buttons and hands the wheel back when the range is one level", (): void => {
		const onZoomChange = vi.fn<(zoom: number) => void>();
		renderGantt(onZoomChange, PINNED);
		const buttons = zoomButtons();
		expect(buttons).toHaveLength(2);
		act((): void => {
			for (const button of buttons) {
				fireEvent.click(button);
			}
		});
		expect(ctrlWheel(timelineViewport()).defaultPrevented).toBe(false);
		expect(onZoomChange).not.toHaveBeenCalled();
	});
});
