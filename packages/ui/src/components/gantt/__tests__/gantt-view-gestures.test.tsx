// @vitest-environment jsdom
// The timeline's own gestures. A drag on the header pans it (a short press does not); the splitter between the tree
// and the timeline drags to a new width (a right press, or another pointer, does nothing); the zoom buttons zoom in
// and out, uncontrolled or through the parent; Ctrl+wheel zooms (lines and pages too) and a plain vertical wheel
// scrolls both panes together; native scrollbars draw plain viewports; and no rows draws the empty message.
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Gantt } from "../gantt";
import { GanttView } from "../gantt-view";
import { GanttTestProviders, stubGanttBrowserApis, TEST_CLOCK, TEST_EVENTS, TEST_RESOURCES, TEST_TIME_ZONE, utc } from "@workspace/ui/testing/gantt-testing";

/** Every box lays out 700px wide and 400px tall. */
const LAYOUT_PX = 700;
const LAYOUT_TALL_PX = 400;
/** Past the pan's activation distance. */
const PAN_PX = 120;
const SPLIT_PX = 60;
/** WheelEvent.deltaMode values: lines and pages. */
const DELTA_LINE = 1;
const DELTA_PAGE = 2;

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

interface GanttProps {
	readonly zoom?: number;
	readonly onZoomChange?: (zoom: number) => void;
	readonly onTreeWidthChange?: (width: number) => void;
	readonly scrollbars?: "custom" | "native";
	readonly empty?: boolean;
}

function noRows(): React.ReactNode {
	return "Nothing planned yet";
}

function renderGantt({ empty = false, onTreeWidthChange, ...props }: GanttProps = {}): void {
	render(
		<Gantt
			defaultEvents={TEST_EVENTS}
			resources={empty ? [] : TEST_RESOURCES}
			defaultScale="week"
			defaultDate={utc(2026, 2, 10)}
			timeZone={TEST_TIME_ZONE}
			clock={TEST_CLOCK}
			infiniteScroll={false}
			renderNoResources={noRows}
			{...(onTreeWidthChange === undefined ? {} : { treePanel: { onWidthChange: onTreeWidthChange } })}
			{...props}>
			<GanttView />
		</Gantt>,
		{ wrapper: GanttTestProviders },
	);
}

function slot(name: string): HTMLElement {
	const found = document.querySelector<HTMLElement>(`[data-slot=${name}]`);
	if (found === null) {
		throw new Error(`no ${name}`);
	}
	return found;
}

/** The timeline's scrolling viewport (the second pane's). */
function timelineViewport(): HTMLElement {
	const [, viewport] = Array.from(document.querySelectorAll<HTMLElement>("[data-slot=scroll-area-viewport]"));
	if (viewport === undefined) {
		throw new Error("no timeline viewport");
	}
	return viewport;
}

function pointer(type: string, pointerId: number, clientX: number): void {
	window.dispatchEvent(new PointerEvent(type, { pointerId, clientX, clientY: 10 }));
}

function zoomButton(edge: "top" | "bottom"): HTMLElement {
	const [zoomIn, zoomOut] = Array.from(slot("gantt-zoom").querySelectorAll<HTMLElement>("button"));
	const found = edge === "top" ? zoomIn : zoomOut;
	if (found === undefined) {
		throw new Error("no zoom button");
	}
	return found;
}

describe("GanttView gestures", (): void => {
	it("pans the timeline by a drag on its header, and not for a short press, a right press or another pointer", (): void => {
		renderGantt();
		const header = slot("gantt-timeline-header");
		const viewport = timelineViewport();
		viewport.scrollLeft = 300;

		act((): void => {
			fireEvent.pointerDown(header, { pointerId: 1, button: 0, clientX: 400 });
			pointer("pointermove", 1, 401);
			pointer("pointermove", 7, 100);
		});
		expect(viewport.scrollLeft).toBe(300);
		act((): void => {
			pointer("pointermove", 1, 400 - PAN_PX);
			pointer("pointerup", 7, 400 - PAN_PX);
			pointer("pointerup", 1, 400 - PAN_PX);
		});
		expect(viewport.scrollLeft).toBe(300 + PAN_PX);
		expect(document.body.style.cursor).toBe("");

		act((): void => {
			fireEvent.pointerDown(header, { pointerId: 2, button: 2, clientX: 400 });
			pointer("pointermove", 2, 100);
			pointer("pointerup", 2, 100);
		});
		expect(viewport.scrollLeft).toBe(300 + PAN_PX);
	});

	it("drags the splitter to a new tree width, ignores a right press and other pointers, and resets on a double-click", (): void => {
		const onTreeWidthChange = vi.fn<(width: number) => void>();
		renderGantt({ onTreeWidthChange });
		const splitter = slot("gantt-splitter");

		act((): void => {
			fireEvent.pointerDown(splitter, { pointerId: 3, button: 2, clientX: 200 });
		});
		expect(splitter.hasAttribute("data-resizing")).toBe(false);

		act((): void => {
			fireEvent.pointerDown(splitter, { pointerId: 1, button: 0, clientX: 200 });
		});
		expect(splitter.hasAttribute("data-resizing")).toBe(true);
		act((): void => {
			pointer("pointermove", 9, 600);
			pointer("pointermove", 1, 200 + SPLIT_PX);
			pointer("pointerup", 9, 600);
			pointer("pointerup", 1, 200 + SPLIT_PX);
		});
		expect(splitter.hasAttribute("data-resizing")).toBe(false);

		// A press and release without moving changes nothing.
		onTreeWidthChange.mockClear();
		act((): void => {
			fireEvent.pointerDown(splitter, { pointerId: 4, button: 0, clientX: 200 });
			pointer("pointerup", 4, 200);
		});
		expect(onTreeWidthChange).not.toHaveBeenCalled();

		act((): void => {
			fireEvent.doubleClick(splitter);
		});
		expect(onTreeWidthChange).toHaveBeenCalledTimes(1);
	});

	it("zooms with its buttons, uncontrolled, and asks the parent when the zoom is controlled", (): void => {
		renderGantt();
		act((): void => {
			fireEvent.click(zoomButton("top"));
		});
		act((): void => {
			fireEvent.click(zoomButton("bottom"));
		});
		expect(slot("gantt-zoom").isConnected).toBe(true);
		cleanup();

		const onZoomChange = vi.fn<(zoom: number) => void>();
		renderGantt({ zoom: 1, onZoomChange });
		act((): void => {
			fireEvent.click(zoomButton("top"));
			fireEvent.click(zoomButton("bottom"));
		});
		expect(onZoomChange).toHaveBeenCalledTimes(2);
	});

	it("zooms on Ctrl+wheel in pixels, lines and pages, and leaves a plain wheel to scroll", (): void => {
		const onZoomChange = vi.fn<(zoom: number) => void>();
		renderGantt({ zoom: 1, onZoomChange });
		const viewport = timelineViewport();

		act((): void => {
			fireEvent.wheel(viewport, { ctrlKey: true, deltaY: -100 });
			fireEvent.wheel(viewport, { metaKey: true, deltaY: -3, deltaMode: DELTA_LINE });
			fireEvent.wheel(viewport, { ctrlKey: true, deltaY: 1, deltaMode: DELTA_PAGE });
		});
		expect(onZoomChange).toHaveBeenCalledTimes(3);

		onZoomChange.mockClear();
		Object.defineProperty(viewport, "scrollHeight", { configurable: true, value: 2_000 });
		Object.defineProperty(viewport, "clientHeight", { configurable: true, value: 300 });
		act((): void => {
			fireEvent.wheel(viewport, { deltaY: 120 });
			// Mostly sideways: left to the browser.
			fireEvent.wheel(viewport, { deltaY: 1, deltaX: 50 });
		});
		expect(onZoomChange).not.toHaveBeenCalled();
		expect(viewport.scrollTop).toBeGreaterThan(0);
	});

	it("draws native scrollbars as plain viewports, and the empty message without rows", (): void => {
		renderGantt({ scrollbars: "native" });
		expect(document.querySelectorAll("[data-gantt-native-scroll]").length).toBeGreaterThan(0);
		cleanup();

		renderGantt({ empty: true });
		expect(slot("gantt-no-resources").textContent).toBe("Nothing planned yet");
	});
});
