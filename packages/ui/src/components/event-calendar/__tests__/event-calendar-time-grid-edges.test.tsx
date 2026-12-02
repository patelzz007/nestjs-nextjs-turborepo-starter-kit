// @vitest-environment jsdom
// The time grid's edges. A drag onto a slot the consumer refuses draws its ghost as invalid, for a timed event and
// for an all-day bar alike. Without weekends, a window that lands entirely on a weekend still shows its days. A key
// the consumer already handled is left alone, and the now line can be turned off.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { parseISO } from "date-fns";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CalendarHarness, ResizeObserverStub, testRect } from "@workspace/ui/testing/event-calendar-test-harness";
import { EventCalendarDaysView, EventCalendarWeekView } from "../event-calendar-time-grid";

const COLUMN_WIDTH_PX = 100;
/** 1px per minute: a full-day column is 1440px tall. */
const COLUMN_HEIGHT_PX = 1440;
const ALL_DAY_ROW_PX = 30;

function refuseDrop(): boolean {
	return false;
}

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

function ghost(): HTMLElement | null {
	return document.querySelector<HTMLElement>("[data-slot=event-calendar-drag-ghost]");
}

describe("EventCalendar time grid edges", () => {
	it("draws an invalid ghost for a refused timed drop", (): void => {
		render(
			<CalendarHarness view="week" canDropEvent={refuseDrop}>
				<EventCalendarWeekView />
			</CalendarHarness>,
		);
		const standup = screen.getByRole("button", { name: /^Standup/u });
		act((): void => {
			fireEvent.pointerDown(standup, { pointerId: 1, button: 0, clientX: 150, clientY: 545 });
		});
		act((): void => {
			fireEvent.pointerMove(window, { pointerId: 1, clientX: 250, clientY: 700 });
		});
		expect(ghost()?.hasAttribute("data-drop-invalid")).toBe(true);
		act((): void => {
			fireEvent.pointerUp(window, { pointerId: 1, clientX: 250, clientY: 700 });
		});
		expect(ghost()).toBeNull();
	});

	it("draws an invalid ghost for a refused all-day drop", (): void => {
		render(
			<CalendarHarness view="week" canDropEvent={refuseDrop}>
				<EventCalendarWeekView />
			</CalendarHarness>,
		);
		const offsite = screen.getByRole("button", { name: /^Offsite/u });
		act((): void => {
			fireEvent.pointerDown(offsite, { pointerId: 2, button: 0, clientX: 250, clientY: 10 });
		});
		act((): void => {
			fireEvent.pointerMove(window, { pointerId: 2, clientX: 450, clientY: 10 });
		});
		expect(ghost()?.hasAttribute("data-drop-invalid")).toBe(true);
		act((): void => {
			fireEvent.pointerUp(window, { pointerId: 2, clientX: 450, clientY: 10 });
		});
	});

	it("shows a weekend-only window's days even without weekends", (): void => {
		render(
			<CalendarHarness view="days" dayCount={2} date={parseISO("2026-03-14T12:00:00Z")} viewSettings={{ weekends: false }}>
				<EventCalendarDaysView />
			</CalendarHarness>,
		);
		// Saturday and Sunday: no workday to keep, so both stay.
		expect(document.querySelectorAll("[data-slot=event-calendar-day-column]")).toHaveLength(2);
	});

	it("leaves a handled key alone, and draws no now line when it is off", (): void => {
		const onKeyDown = vi.fn((event: React.KeyboardEvent<HTMLDivElement>): void => {
			event.preventDefault();
		});
		render(
			<CalendarHarness view="week" viewSettings={{ nowIndicator: false }}>
				<EventCalendarWeekView onKeyDown={onKeyDown} />
			</CalendarHarness>,
		);
		const grid = screen.getByRole("grid");
		act((): void => {
			fireEvent.keyDown(grid, { key: "ArrowDown" });
		});
		expect(onKeyDown).toHaveBeenCalled();
		expect(document.querySelector("[data-slot=event-calendar-now-indicator]")).toBeNull();
	});
});
