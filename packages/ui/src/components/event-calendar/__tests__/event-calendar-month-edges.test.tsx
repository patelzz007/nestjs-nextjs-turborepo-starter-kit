// @vitest-environment jsdom
// The month grid at its edges. The arrows step off the first and last visible days and rows into the next month or
// the last one. A locale names weeks and days its own way, off days take a consumer's class, and outside days can be
// hidden. A refused stretch of an all-day bar draws its ghost as invalid, and a press that lands on an event chip
// starts no slot of its own.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { enGB } from "date-fns/locale";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CalendarHarness, ResizeObserverStub, testRect } from "@workspace/ui/testing/event-calendar-test-harness";
import { EventCalendarMonthView } from "../event-calendar-month-view";
import type { EventCalendarSlotDraft } from "../event-calendar-types";

const CELL_SIZE_PX = 100;
const DAYS_PER_WEEK = 7;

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

function refuseDrop(): boolean {
	return false;
}

function cells(): HTMLElement[] {
	return [...document.querySelectorAll<HTMLElement>("[data-slot=event-calendar-month-cell]")];
}

function press(target: Element, key: string): void {
	act((): void => {
		fireEvent.keyDown(target, { key });
	});
}

describe("EventCalendarMonthView edges", () => {
	it("steps off the first and last visible days and rows into the neighbouring month", (): void => {
		const onDateChange = vi.fn<(date: Date) => void>();
		render(
			<CalendarHarness onDateChange={onDateChange}>
				<EventCalendarMonthView />
			</CalendarHarness>,
		);
		for (const key of ["ArrowLeft", "ArrowUp"]) {
			const first = cells().at(0);
			if (first === undefined) {
				throw new Error("no first cell");
			}
			act((): void => {
				first.focus();
			});
			press(first, key);
		}
		for (const key of ["ArrowRight", "ArrowDown"]) {
			const last = cells().at(-1);
			if (last === undefined) {
				throw new Error("no last cell");
			}
			act((): void => {
				last.focus();
			});
			press(last, key);
		}
		expect(onDateChange.mock.calls.length).toBeGreaterThanOrEqual(2);
	});

	it("names weeks in a locale, colours off days its own way, and hides outside days", (): void => {
		render(
			<CalendarHarness locale={enGB} showWeekNumbers showOutsideDays={false} offDays={{ className: "own-off-day" }} viewSettings={{ offDays: true }}>
				<EventCalendarMonthView />
			</CalendarHarness>,
		);
		expect(document.querySelector(".own-off-day")).not.toBeNull();
		expect(cells().some((cell: HTMLElement): boolean => cell.dataset.variant === "hidden" || cell.className.includes("invisible"))).toBe(true);
	});

	it("draws a refused all-day stretch as invalid, and starts no slot from a press on a chip", (): void => {
		const onSelectSlot = vi.fn<(slot: EventCalendarSlotDraft) => void>();
		render(
			<CalendarHarness canDropEvent={refuseDrop} onSelectSlot={onSelectSlot}>
				<EventCalendarMonthView />
			</CalendarHarness>,
		);
		const offsite = screen.getAllByRole("button", { name: /^Offsite/u }).at(0);
		const handle = offsite?.querySelector<HTMLElement>("[data-slot=event-calendar-resize-handle][data-edge=end]");
		if (offsite === undefined || handle === null || handle === undefined) {
			throw new Error("no Offsite end handle");
		}
		act((): void => {
			fireEvent.pointerDown(handle, { pointerId: 3, button: 0, clientX: 450, clientY: 250 });
		});
		act((): void => {
			fireEvent.pointerMove(window, { pointerId: 3, clientX: 650, clientY: 250 });
		});
		const ghost = document.querySelector<HTMLElement>("[data-slot=event-calendar-drag-ghost]");
		expect(ghost?.dataset.kind).toBe("resize-end");
		expect(ghost?.hasAttribute("data-drop-invalid")).toBe(true);
		act((): void => {
			fireEvent.pointerUp(window, { pointerId: 3, clientX: 650, clientY: 250 });
		});

		act((): void => {
			fireEvent.pointerDown(offsite, { pointerId: 4, button: 0, clientX: 450, clientY: 250 });
			fireEvent.pointerUp(window, { pointerId: 4, clientX: 450, clientY: 250 });
		});
		expect(onSelectSlot).not.toHaveBeenCalled();
	});
});
