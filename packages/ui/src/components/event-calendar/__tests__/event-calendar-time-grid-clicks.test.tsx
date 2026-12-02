// @vitest-environment jsdom
// The time grid's clicks and presses on their quieter paths. A click on a laid-out column picks the slot under the
// pointer. A click or press that lands on something inside a column or an all-day cell, or a click that only ends a
// drag, asks for nothing. A key on a column the grid does not know is left alone. Hour bounds that hide an event
// repack the events that remain.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CalendarHarness, ResizeObserverStub, testRect } from "@workspace/ui/testing/event-calendar-test-harness";
import type { EventCalendarSlotInfo } from "../event-calendar-types";
import { EventCalendarDayView, EventCalendarWeekView } from "../event-calendar-time-grid";

const COLUMN_WIDTH_PX = 100;
/** 1px per minute: a full-day column is 1440px tall. */
const COLUMN_HEIGHT_PX = 1440;
const ALL_DAY_ROW_PX = 30;
/** 600px down a 1px-per-minute column is 10:00. */
const TEN_O_CLOCK_PX = 600;

type OnSlotClick = (slot: EventCalendarSlotInfo) => void;

beforeEach((): void => {
	vi.stubGlobal("ResizeObserver", ResizeObserverStub);
	vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function stubRect(this: Element): DOMRect {
		if (!(this instanceof HTMLElement)) {
			return testRect(0, 0, 0, 0);
		}
		if (this.dataset.slot === "event-calendar-day-column") {
			const columns = [...document.querySelectorAll("[data-slot=event-calendar-day-column]")];
			return testRect(columns.indexOf(this) * COLUMN_WIDTH_PX, 0, COLUMN_WIDTH_PX, COLUMN_HEIGHT_PX);
		}
		if (this.dataset.slot === "event-calendar-all-day-cell") {
			const cells = [...document.querySelectorAll("[data-slot=event-calendar-all-day-cell]")];
			return testRect(cells.indexOf(this) * COLUMN_WIDTH_PX, 0, COLUMN_WIDTH_PX, ALL_DAY_ROW_PX);
		}
		return testRect(0, 0, COLUMN_WIDTH_PX * 7, COLUMN_HEIGHT_PX);
	});
});

afterEach((): void => {
	cleanup();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

function renderWeek(onSlotClick: OnSlotClick): void {
	render(
		<CalendarHarness view="week" onSlotClick={onSlotClick}>
			<EventCalendarWeekView />
		</CalendarHarness>,
	);
}

function column(name: string): HTMLElement {
	return screen.getByRole("gridcell", { name });
}

function cursorOf(element: HTMLElement): HTMLElement {
	const cursor = element.querySelector<HTMLElement>("[data-slot=event-calendar-slot-cursor]");
	if (cursor === null) {
		throw new Error("no slot cursor");
	}
	return cursor;
}

function ghost(): HTMLElement | null {
	return document.querySelector<HTMLElement>("[data-slot=event-calendar-drag-ghost]");
}

describe("EventCalendar time grid clicks", () => {
	it("picks the slot under the pointer on a laid-out column", (): void => {
		const onSlotClick = vi.fn<OnSlotClick>();
		renderWeek(onSlotClick);
		act((): void => {
			fireEvent.click(column("Monday, March 16th, 2026"), { clientX: 150, clientY: TEN_O_CLOCK_PX });
		});
		expect(onSlotClick).toHaveBeenCalledWith(expect.objectContaining({ date: new Date("2026-03-16T10:00:00Z"), allDay: false }), expect.anything());
	});

	it("asks for nothing from a click or press on something inside a column", (): void => {
		const onSlotClick = vi.fn<OnSlotClick>();
		renderWeek(onSlotClick);
		const cursor = cursorOf(column("Monday, March 16th, 2026"));
		act((): void => {
			fireEvent.pointerDown(cursor, { pointerId: 1, button: 0, clientX: 150, clientY: TEN_O_CLOCK_PX });
		});
		act((): void => {
			fireEvent.pointerMove(window, { pointerId: 1, clientX: 150, clientY: TEN_O_CLOCK_PX + 120 });
		});
		expect(ghost()).toBeNull();
		act((): void => {
			fireEvent.pointerUp(window, { pointerId: 1, clientX: 150, clientY: TEN_O_CLOCK_PX + 120 });
			fireEvent.click(cursor);
		});
		expect(onSlotClick).not.toHaveBeenCalled();
	});

	it("asks for nothing from the click that ends a drag-create on a column or an all-day cell", (): void => {
		const onSlotClick = vi.fn<OnSlotClick>();
		renderWeek(onSlotClick);
		const monday = column("Monday, March 16th, 2026");
		act((): void => {
			fireEvent.pointerDown(monday, { pointerId: 2, button: 0, clientX: 150, clientY: TEN_O_CLOCK_PX });
		});
		act((): void => {
			fireEvent.pointerMove(window, { pointerId: 2, clientX: 150, clientY: TEN_O_CLOCK_PX + 120 });
		});
		act((): void => {
			fireEvent.pointerUp(window, { pointerId: 2, clientX: 150, clientY: TEN_O_CLOCK_PX + 120 });
			fireEvent.click(monday, { clientX: 150, clientY: TEN_O_CLOCK_PX + 120 });
		});

		const [, cell] = document.querySelectorAll<HTMLElement>("[data-slot=event-calendar-all-day-cell]");
		if (cell === undefined) {
			throw new Error("no all-day cell");
		}
		act((): void => {
			fireEvent.pointerDown(cell, { pointerId: 3, button: 0, clientX: 150, clientY: 10 });
		});
		act((): void => {
			fireEvent.pointerMove(window, { pointerId: 3, clientX: 350, clientY: 10 });
		});
		act((): void => {
			fireEvent.pointerUp(window, { pointerId: 3, clientX: 350, clientY: 10 });
			fireEvent.click(cell);
		});
		expect(onSlotClick).not.toHaveBeenCalled();
	});

	it("leaves a key on a column it does not know alone", (): void => {
		renderWeek(vi.fn<OnSlotClick>());
		const monday = column("Monday, March 16th, 2026");
		monday.dataset.ecColKey = "unknown";
		act((): void => {
			monday.focus();
		});
		const event = new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true });
		act((): void => {
			monday.dispatchEvent(event);
		});
		// Regression: an unknown key once resolved to the last column (`at(-1)`), so ArrowRight jumped focus to Sunday.
		expect(event.defaultPrevented).toBe(false);
		expect(document.activeElement).toBe(monday);
	});
});

describe("EventCalendar time grid hour bounds", () => {
	it("repacks the events left once the bounds hide one", (): void => {
		render(
			<CalendarHarness view="day" date={new Date("2026-03-16T10:00:00Z")}>
				<EventCalendarDayView dayStartHour={10} dayEndHour={18} showAllDay={false} />
			</CalendarHarness>,
		);
		expect(screen.queryByRole("button", { name: /^Standup/u })).toBeNull();
		expect(screen.getByRole("button", { name: /^Design review/u })).not.toBeNull();
	});
});
