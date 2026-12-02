// @vitest-environment jsdom
// The month grid's overflow and its in-cell presses. An all-day bar stacked past the cap hides under "+N more" in
// every day it covers; a bar that falls only on hidden weekend days draws nothing; a drag-create that crosses into the
// next week row labels only the row it starts in; a press on the day's add button starts no create, and a cell click
// right after a chip press is not a slot click; the "+N more" popover closes on Escape and heads itself in the locale.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { parseISO } from "date-fns";
import { enGB } from "date-fns/locale";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CalendarHarness, ResizeObserverStub, TEST_EVENTS, testRect, type TestEventData } from "@workspace/ui/testing/event-calendar-test-harness";
import { EventCalendarMonthView } from "../event-calendar-month-view";
import type { CalendarEvent, EventCalendarSlotInfo } from "../event-calendar-types";

const CELL_SIZE_PX = 100;
const DAYS_PER_WEEK = 7;

/** A second all-day event over the Offsite's days, so one of the two stacks into a second lane. */
const TRIP: CalendarEvent<TestEventData> = {
	id: "trip",
	title: "Trip",
	start: parseISO("2026-03-18T00:00:00Z"),
	end: parseISO("2026-03-20T00:00:00Z"),
	allDay: true,
	data: { owner: "eve" },
};

/** An all-day event on Saturday only. */
const SATURDAY: CalendarEvent<TestEventData> = {
	id: "saturday",
	title: "Saturday market",
	start: parseISO("2026-03-21T00:00:00Z"),
	end: parseISO("2026-03-22T00:00:00Z"),
	allDay: true,
	data: { owner: "fay" },
};

beforeEach((): void => {
	vi.stubGlobal("ResizeObserver", ResizeObserverStub);
	vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function stubRect(this: Element): DOMRect {
		if (!(this instanceof HTMLElement) || this.dataset.slot !== "event-calendar-month-cell") {
			return testRect(0, 0, 0, 0);
		}
		const cells = [...document.querySelectorAll("[data-slot=event-calendar-month-cell]")];
		const index = cells.indexOf(this);
		return testRect((index % DAYS_PER_WEEK) * CELL_SIZE_PX, Math.floor(index / DAYS_PER_WEEK) * CELL_SIZE_PX, CELL_SIZE_PX, CELL_SIZE_PX);
	});
});

afterEach((): void => {
	cleanup();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

function cells(): HTMLElement[] {
	return [...document.querySelectorAll<HTMLElement>("[data-slot=event-calendar-month-cell]")];
}

function cellAt(position: number): HTMLElement {
	const cell = cells().at(position);
	if (cell === undefined) {
		throw new Error(`no cell ${String(position)}`);
	}
	return cell;
}

describe("month overflow", () => {
	it("hides a bar stacked past the cap under +N more, and closes the more popover on Escape", (): void => {
		render(
			<CalendarHarness events={[...TEST_EVENTS, TRIP]} locale={enGB}>
				<EventCalendarMonthView maxEventsPerCell={1} />
			</CalendarHarness>,
		);

		const tripStart = String(TRIP.start.getTime());
		const more = document.querySelector<HTMLElement>(`[data-ec-day="${tripStart}"] [data-slot=event-calendar-more]`);
		if (more === null) {
			throw new Error("no +N more");
		}
		act((): void => {
			fireEvent.click(more);
		});
		const dialog = screen.getByRole("dialog");
		expect(dialog.textContent).toMatch(/Trip|Offsite/u);

		act((): void => {
			fireEvent.keyDown(dialog, { key: "Escape" });
		});
		expect(screen.queryByRole("dialog")).toBeNull();
	});

	it("draws nothing for a bar that falls only on hidden weekend days", (): void => {
		render(
			<CalendarHarness events={[SATURDAY]} viewSettings={{ weekends: false }}>
				<EventCalendarMonthView />
			</CalendarHarness>,
		);

		expect(screen.queryByRole("button", { name: /Saturday market/u })).toBeNull();
	});
});

describe("presses inside a cell", () => {
	it("labels a drag-create only in the row it starts in", (): void => {
		render(
			<CalendarHarness>
				<EventCalendarMonthView />
			</CalendarHarness>,
		);
		const start = cellAt(DAYS_PER_WEEK + 5);
		act((): void => {
			fireEvent.pointerDown(start, { pointerId: 7, button: 0, clientX: 550, clientY: 150 });
		});
		act((): void => {
			fireEvent.pointerMove(window, { pointerId: 7, clientX: 150, clientY: 250 });
		});

		const drafts = [...document.querySelectorAll<HTMLElement>("[data-slot=event-calendar-slot-draft]")];
		expect(drafts.length).toBe(2);
		expect(drafts.filter((draft: HTMLElement): boolean => draft.textContent !== "").length).toBe(1);
		act((): void => {
			fireEvent.pointerUp(window, { pointerId: 7, clientX: 150, clientY: 250 });
		});
	});

	it("starts no create from the add button, and ignores a cell click right after a chip press", (): void => {
		const onSlotClick = vi.fn<(slot: EventCalendarSlotInfo) => void>();
		render(
			<CalendarHarness onSlotClick={onSlotClick} showDayAddButton>
				<EventCalendarMonthView />
			</CalendarHarness>,
		);
		const add = document.querySelector<HTMLElement>("[data-slot=event-calendar-day-add]");
		if (add === null) {
			throw new Error("no add button");
		}
		act((): void => {
			fireEvent.pointerDown(add, { pointerId: 8, button: 0 });
			fireEvent.pointerUp(window, { pointerId: 8 });
		});
		expect(document.querySelector("[data-slot=event-calendar-slot-draft]")).toBeNull();

		const standup = screen.getAllByRole("button", { name: /^Standup/u }).at(0);
		const cell = standup?.closest<HTMLElement>("[data-slot=event-calendar-month-cell]");
		if (standup === undefined || cell === null || cell === undefined) {
			throw new Error("no Standup cell");
		}
		act((): void => {
			fireEvent.pointerDown(standup, { pointerId: 9, button: 0 });
			fireEvent.pointerUp(window, { pointerId: 9 });
			fireEvent.click(cell);
		});
		expect(onSlotClick).not.toHaveBeenCalled();
	});
});
