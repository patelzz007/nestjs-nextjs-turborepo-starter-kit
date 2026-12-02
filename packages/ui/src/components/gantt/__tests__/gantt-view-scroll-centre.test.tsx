// @vitest-environment jsdom
// Mapping a pixel of the timeline onto an instant. With no axis, or an axis with no width (a hidden tab, a collapsed
// panel, before layout), there is no instant: the zoom anchor and the range-growth anchor used to divide by the zero
// width, wrote NaN into the viewport's scroll position (a browser jumps to the timeline's start), and the next scroll
// measure threw "Invalid time value".
import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Gantt } from "../gantt";
import { GanttNav } from "../gantt-nav";
import { GanttView } from "../gantt-view";
import { instantAtOffset } from "../gantt-view-shared";
import { sweepEveryControl } from "@workspace/ui/testing/control-sweep";
import { GanttTestProviders, stubGanttBrowserApis, TEST_CLOCK, TEST_EVENTS, TEST_RESOURCES, TEST_TIME_ZONE, utc } from "@workspace/ui/testing/gantt-testing";

/** A viewport holding an axis that spans `[startMs, endMs]` over `widthPx`, scrolled `scrollPx` in. */
function viewportWithAxis(startMs: number, endMs: number, widthPx: number, scrollPx: number): HTMLElement {
	const viewport = document.createElement("div");
	const axis = document.createElement("div");
	axis.dataset.ganttAxis = "";
	axis.dataset.ganttRangeStart = String(startMs);
	axis.dataset.ganttRangeEnd = String(endMs);
	Object.defineProperty(axis, "offsetWidth", { configurable: true, value: widthPx });
	viewport.appendChild(axis);
	viewport.scrollLeft = scrollPx;
	return viewport;
}

describe("instantAtOffset", (): void => {
	it("maps a pixel past the scroll start onto the axis's range", (): void => {
		expect(instantAtOffset(viewportWithAxis(0, 1_000, 100, 0), 50)).toBe(500);
	});

	it("has no instant without an axis, or for an axis with no width", (): void => {
		expect(instantAtOffset(document.createElement("div"), 10)).toBeNull();
		expect(instantAtOffset(viewportWithAxis(0, 1_000, 0, 0), 10)).toBeNull();
	});
});

function noAnimations(): readonly Animation[] {
	return [];
}

describe("GanttView with an axis that has not laid out", (): void => {
	const nonFinite: number[] = [];

	beforeEach((): void => {
		nonFinite.length = 0;
		stubGanttBrowserApis();
		Object.defineProperty(Element.prototype, "getAnimations", { configurable: true, writable: true, value: noAnimations });
		const original = Object.getOwnPropertyDescriptor(Element.prototype, "scrollLeft");
		vi.spyOn(Element.prototype, "scrollLeft", "set").mockImplementation(function recordScroll(this: Element, value: number): void {
			if (!Number.isFinite(value)) {
				nonFinite.push(value);
			}
			original?.set?.call(this, value);
		});
		vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "requestAnimationFrame", "cancelAnimationFrame"] });
	});

	afterEach((): void => {
		cleanup();
		vi.useRealTimers();
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
	});

	it("zooms, scrolls and grows without ever writing a non-finite scroll position", async (): Promise<void> => {
		const { container } = render(
			<Gantt defaultEvents={TEST_EVENTS} resources={TEST_RESOURCES} defaultScale="week" defaultDate={utc(2026, 2, 10)} timeZone={TEST_TIME_ZONE} clock={TEST_CLOCK}>
				<GanttNav />
				<GanttView />
			</Gantt>,
			{ wrapper: GanttTestProviders },
		);

		await sweepEveryControl();

		expect(nonFinite).toEqual([]);
		expect(container.childElementCount).toBeGreaterThan(0);
	}, 60_000);
});
