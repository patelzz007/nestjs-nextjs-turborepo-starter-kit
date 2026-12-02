// @vitest-environment jsdom
// The time grids at their edges. A timed block's resize draws a resize ghost while the pointer is down; an all-day
// bar that falls only on hidden weekend days draws nothing in the week; in the resource view a caller's key handler can
// keep the grid's keys, the all-day row and the now line can be turned off, and a press on an all-day chip's resize
// handle starts no create in its cell.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { parseISO } from "date-fns";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CalendarHarness, ResizeObserverStub, testRect, type TestEventData } from "@workspace/ui/testing/event-calendar-test-harness";
import { EventCalendarResourceView } from "../event-calendar-resource-view";
import { EventCalendarWeekView } from "../event-calendar-time-grid";
import type { CalendarEvent, EventCalendarResource } from "../event-calendar-types";

const COLUMN_WIDTH_PX = 100;
/** 1px per minute: a full-day column is 1440px tall. */
const COLUMN_HEIGHT_PX = 1440;

const SATURDAY: CalendarEvent<TestEventData> = {
	id: "saturday",
	title: "Saturday market",
	start: parseISO("2026-03-21T00:00:00Z"),
	end: parseISO("2026-03-22T00:00:00Z"),
	allDay: true,
	data: { owner: "fay" },
};

const RESOURCES: readonly EventCalendarResource[] = [
	{ id: "a", title: "Room A" },
	{ id: "b", title: "Room B" },
];

const BOOKINGS: readonly CalendarEvent<TestEventData>[] = [
	{ id: "a1", title: "In A", start: parseISO("2026-03-16T09:00:00Z"), end: parseISO("2026-03-16T10:00:00Z"), resourceId: "a", data: { owner: "ana" } },
	{ id: "b2", title: "B all day", start: parseISO("2026-03-16T00:00:00Z"), end: parseISO("2026-03-17T00:00:00Z"), allDay: true, resourceId: "b", data: { owner: "ben" } },
];

const BOOKING_DATE = parseISO("2026-03-16T08:00:00Z");

beforeEach((): void => {
	vi.stubGlobal("ResizeObserver", ResizeObserverStub);
	vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function stubRect(this: Element): DOMRect {
		if (this instanceof HTMLElement && this.dataset.slot === "event-calendar-day-column") {
			const columns = [...document.querySelectorAll("[data-slot=event-calendar-day-column]")];
			return testRect(columns.indexOf(this) * COLUMN_WIDTH_PX, 0, COLUMN_WIDTH_PX, COLUMN_HEIGHT_PX);
		}
		return testRect(0, 0, 0, 0);
	});
});

afterEach((): void => {
	cleanup();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

function handleOf(name: RegExp, edge: "start" | "end"): HTMLElement {
	const found = screen.getByRole("button", { name }).querySelector<HTMLElement>(`[data-slot=event-calendar-resize-handle][data-edge=${edge}]`);
	if (found === null) {
		throw new Error(`no ${edge} handle`);
	}
	return found;
}

describe("the week grid", () => {
	it("draws a resize ghost while a timed block's end is dragged", (): void => {
		render(
			<CalendarHarness view="week">
				<EventCalendarWeekView />
			</CalendarHarness>,
		);
		act((): void => {
			fireEvent.pointerDown(handleOf(/^Standup/u, "end"), { pointerId: 1, button: 0, clientX: 150, clientY: 570 });
		});
		act((): void => {
			fireEvent.pointerMove(window, { pointerId: 1, clientX: 150, clientY: 630 });
		});

		expect(document.querySelector<HTMLElement>("[data-slot=event-calendar-drag-ghost]")?.dataset.kind).toBe("resize-end");
		act((): void => {
			fireEvent.pointerUp(window, { pointerId: 1, clientX: 150, clientY: 630 });
		});
	});

	it("draws nothing for an all-day bar that falls only on hidden weekend days", (): void => {
		render(
			<CalendarHarness view="week" events={[SATURDAY]} viewSettings={{ weekends: false }}>
				<EventCalendarWeekView />
			</CalendarHarness>,
		);

		expect(screen.queryByRole("button", { name: /Saturday market/u })).toBeNull();
	});
});

describe("the resource grid", () => {
	it("leaves the keys to a caller that kept them, and drops the all-day row and the now line", (): void => {
		function keepKeys(event: React.KeyboardEvent<HTMLDivElement>): void {
			event.preventDefault();
		}
		render(
			<CalendarHarness view="resource" date={BOOKING_DATE} events={BOOKINGS} resources={RESOURCES} viewSettings={{ nowIndicator: false }}>
				<EventCalendarResourceView showAllDay={false} onKeyDown={keepKeys} />
			</CalendarHarness>,
		);
		const [first] = [...document.querySelectorAll<HTMLElement>("[data-slot=event-calendar-day-column]")];
		if (first === undefined) {
			throw new Error("no column");
		}
		act((): void => {
			first.focus();
			fireEvent.keyDown(first, { key: "ArrowRight" });
		});

		expect(document.activeElement).toBe(first);
		expect(document.querySelector("[data-slot=event-calendar-all-day-section]")).toBeNull();
		expect(document.querySelector("[data-slot=event-calendar-now-indicator]")).toBeNull();
	});

	it("starts no create in an all-day cell from a press on its chip's resize handle", (): void => {
		render(
			<CalendarHarness view="resource" date={BOOKING_DATE} events={BOOKINGS} resources={RESOURCES}>
				<EventCalendarResourceView />
			</CalendarHarness>,
		);
		const handle = handleOf(/^B all day/u, "end");
		act((): void => {
			fireEvent.pointerDown(handle, { pointerId: 2, button: 0, clientX: 150, clientY: 10 });
		});

		expect(document.querySelector("[data-slot=event-calendar-slot-draft]")).toBeNull();
		act((): void => {
			fireEvent.pointerUp(window, { pointerId: 2, clientX: 150, clientY: 10 });
		});
	});
});
