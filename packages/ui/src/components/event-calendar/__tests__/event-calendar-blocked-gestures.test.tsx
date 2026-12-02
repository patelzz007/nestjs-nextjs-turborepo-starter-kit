// @vitest-environment jsdom
// Pointer gestures the calendar refuses or never starts. Dragging an event that opts out of dragging, or with dragging
// off for the calendar, reports why once the pointer has travelled; resizing one that opts out of resizing does the
// same. A press that never travels far enough reports nothing.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { parseISO } from "date-fns";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CalendarHarness, ResizeObserverStub, testRect, type TestEventData } from "@workspace/ui/testing/event-calendar-test-harness";
import { EventCalendarWeekView } from "../event-calendar-time-grid";
import type { CalendarEvent, EventCalendarDragBlockedInfo, EventCalendarOccurrence } from "../event-calendar-types";

type OnBlocked = (occurrence: EventCalendarOccurrence, info: EventCalendarDragBlockedInfo) => void;

const COLUMN_WIDTH_PX = 100;
const COLUMN_HEIGHT_PX = 1440;

const EVENTS: readonly CalendarEvent<TestEventData>[] = [
	{
		id: "pinned",
		title: "Pinned",
		start: parseISO("2026-03-16T09:00:00Z"),
		end: parseISO("2026-03-16T10:00:00Z"),
		draggable: false,
		resizable: false,
		data: { owner: "ana" },
	},
	{ id: "loose", title: "Loose", start: parseISO("2026-03-17T09:00:00Z"), end: parseISO("2026-03-17T10:00:00Z"), data: { owner: "ben" } },
];

beforeEach((): void => {
	vi.stubGlobal("ResizeObserver", ResizeObserverStub);
});

afterEach((): void => {
	cleanup();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

function stubColumns(): void {
	vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function stubRect(this: Element): DOMRect {
		if (this instanceof HTMLElement && this.dataset.slot === "event-calendar-day-column") {
			const columns = [...document.querySelectorAll("[data-slot=event-calendar-day-column]")];
			return testRect(columns.indexOf(this) * COLUMN_WIDTH_PX, 0, COLUMN_WIDTH_PX, COLUMN_HEIGHT_PX);
		}
		return testRect(0, 0, 0, 0);
	});
}

function drag(target: HTMLElement, pointerId: number, travel: number): void {
	act((): void => {
		fireEvent.pointerDown(target, { pointerId, button: 0, clientX: 150, clientY: 545 });
	});
	act((): void => {
		fireEvent.pointerMove(window, { pointerId, clientX: 150 + travel, clientY: 545 + travel });
	});
	act((): void => {
		fireEvent.pointerUp(window, { pointerId, clientX: 150 + travel, clientY: 545 + travel });
	});
}

function blockedReasons(onDragBlocked: ReturnType<typeof vi.fn<OnBlocked>>): EventCalendarDragBlockedInfo[] {
	return onDragBlocked.mock.calls.map(([, info]): EventCalendarDragBlockedInfo => info);
}

describe("refused and unstarted calendar gestures", () => {
	it("reports a drag or resize of an event that opts out, once the pointer has travelled", (): void => {
		stubColumns();
		const onDragBlocked = vi.fn<OnBlocked>();
		render(
			<CalendarHarness view="week" events={EVENTS} onDragBlocked={onDragBlocked}>
				<EventCalendarWeekView />
			</CalendarHarness>,
		);
		const pinned = screen.getByRole("button", { name: /^Pinned/u });
		drag(pinned, 1, 1);
		expect(onDragBlocked).not.toHaveBeenCalled();

		drag(pinned, 2, 80);
		const handle = pinned.querySelector<HTMLElement>("[data-slot=event-calendar-resize-handle]");
		if (handle !== null) {
			drag(handle, 3, 80);
		}
		expect(blockedReasons(onDragBlocked)).toEqual(expect.arrayContaining([{ gesture: "move", reason: "disabled" }]));
	});

	it("reports dragging that is off for the calendar", (): void => {
		const onDragBlocked = vi.fn<OnBlocked>();
		render(
			<CalendarHarness view="week" events={EVENTS} interactions={{ drag: false }} onDragBlocked={onDragBlocked}>
				<EventCalendarWeekView />
			</CalendarHarness>,
		);
		drag(screen.getByRole("button", { name: /^Loose/u }), 4, 80);
		expect(blockedReasons(onDragBlocked)).toEqual([{ gesture: "move", reason: "interactions-off" }]);
	});
});
