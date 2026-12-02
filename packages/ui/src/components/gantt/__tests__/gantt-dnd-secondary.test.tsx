// @vitest-environment jsdom
// Gestures the bar and the track refuse. A secondary-button press on a resize handle or on the track starts nothing,
// and a keyboard resize of a bar that may not be resized is left to the page.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Gantt } from "../gantt";
import { cancelActiveGanttGestures } from "../gantt-dnd";
import type { GanttEvent, GanttProposedUpdate, GanttSlotDraft, GanttUpdateResult } from "../gantt-types";
import { GanttView } from "../gantt-view";
import { GanttTestProviders, stubGanttBrowserApis, TEST_CLOCK, TEST_TIME_ZONE, utc } from "@workspace/ui/testing/gantt-testing";

const ALPHA: GanttEvent = { id: "a", title: "Alpha", start: utc(2026, 2, 9), end: utc(2026, 2, 10), allDay: true, resourceId: "r" };
const FIXED: GanttEvent = { id: "f", title: "Fixed", start: utc(2026, 2, 11), end: utc(2026, 2, 12), allDay: true, resourceId: "r", resizable: false };
const AXIS_RECT = DOMRect.fromRect({ x: 0, y: 0, width: 700, height: 32 });
const ROW_PX = 40;
const SECONDARY_BUTTON = 2;

type OnUpdate = (update: GanttProposedUpdate) => GanttUpdateResult;

beforeEach((): void => {
	stubGanttBrowserApis();
	vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function layout(this: Element): DOMRect {
		if (this.hasAttribute("data-gantt-axis")) {
			return AXIS_RECT;
		}
		return DOMRect.fromRect({ x: 0, y: 0, width: 700, height: ROW_PX });
	});
});

afterEach((): void => {
	cancelActiveGanttGestures();
	cleanup();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

function renderGantt(onEventUpdate: OnUpdate, onSelectSlot: (slot: GanttSlotDraft) => void): void {
	render(
		<Gantt
			defaultEvents={[ALPHA, FIXED]}
			resources={[{ id: "r", title: "Row R" }]}
			defaultScale="week"
			defaultDate={utc(2026, 2, 10)}
			timeZone={TEST_TIME_ZONE}
			clock={TEST_CLOCK}
			infiniteScroll={false}
			dragCreate
			onEventUpdate={onEventUpdate}
			onSelectSlot={onSelectSlot}>
			<GanttView />
		</Gantt>,
		{ wrapper: GanttTestProviders },
	);
}

function secondaryDrag(target: Element): void {
	act((): void => {
		fireEvent.pointerDown(target, { pointerId: 3, button: SECONDARY_BUTTON, clientX: 150, clientY: 20, pointerType: "mouse" });
		fireEvent.pointerMove(window, { pointerId: 3, clientX: 400, clientY: 20 });
		fireEvent.pointerUp(window, { pointerId: 3, clientX: 400, clientY: 20 });
	});
}

describe("gantt gestures refused", () => {
	it("starts nothing from a secondary press on a resize handle or the track", (): void => {
		const onEventUpdate = vi.fn<OnUpdate>((): GanttUpdateResult => undefined);
		const onSelectSlot = vi.fn<(slot: GanttSlotDraft) => void>();
		renderGantt(onEventUpdate, onSelectSlot);

		const handle = document.querySelector("[data-slot=gantt-resize-handle]");
		const track = document.querySelector('[data-gantt-row][data-gantt-resource="r"]');
		if (handle === null || track === null) {
			throw new Error("no resize handle or track");
		}
		secondaryDrag(handle);
		secondaryDrag(track);

		expect(onEventUpdate).not.toHaveBeenCalled();
		expect(onSelectSlot).not.toHaveBeenCalled();
	});

	it("leaves a keyboard resize of a bar that may not be resized to the page", (): void => {
		const onEventUpdate = vi.fn<OnUpdate>((): GanttUpdateResult => undefined);
		renderGantt(onEventUpdate, vi.fn<(slot: GanttSlotDraft) => void>());

		const fixed = screen.getByRole("button", { name: /Fixed/u });
		const event = new KeyboardEvent("keydown", { key: "ArrowRight", altKey: true, shiftKey: true, bubbles: true, cancelable: true });
		act((): void => {
			fixed.dispatchEvent(event);
		});
		expect(event.defaultPrevented).toBe(false);
		expect(onEventUpdate).not.toHaveBeenCalled();
	});
});
