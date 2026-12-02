// @vitest-environment jsdom
// The week view's all-day lane and its settings. With a date-fns locale the gutter and the cells speak it; custom
// off days draw with the consumer's class; a click on an empty all-day cell reports an all-day slot (a click on an
// event in it does not), a press on it starts an all-day draft; and an all-day bar dragged along the lane draws its
// ghost and commits whole days.
import { LIST_SLOT_INDEX } from "@workspace/shared";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { de } from "date-fns/locale";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CalendarHarness, ResizeObserverStub, testRect } from "@workspace/ui/testing/event-calendar-test-harness";
import { EventCalendarWeekView } from "../event-calendar-time-grid";
import type { EventCalendarProposedUpdate, EventCalendarSlotDraft, EventCalendarSlotInfo, EventCalendarUpdateResult } from "../event-calendar-types";

const CELL_WIDTH_PX = 100;
const COLUMN_HEIGHT_PX = 1440;

type OnUpdate = (update: EventCalendarProposedUpdate) => EventCalendarUpdateResult;

function acceptUpdate(): EventCalendarUpdateResult {
	return true;
}

beforeEach((): void => {
	vi.stubGlobal("ResizeObserver", ResizeObserverStub);
});

afterEach((): void => {
	cleanup();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

/** Day columns and all-day cells side by side, 100px each, in their own order. */
function stubLayout(): void {
	vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function stubRect(this: Element): DOMRect {
		if (!(this instanceof HTMLElement)) {
			return testRect(0, 0, 0, 0);
		}
		for (const slot of ["event-calendar-day-column", "event-calendar-all-day-cell"]) {
			if (this.dataset.slot === slot) {
				const peers = [...document.querySelectorAll(`[data-slot=${slot}]`)];
				return slot === "event-calendar-day-column"
					? testRect(peers.indexOf(this) * CELL_WIDTH_PX, 100, CELL_WIDTH_PX, COLUMN_HEIGHT_PX)
					: testRect(peers.indexOf(this) * CELL_WIDTH_PX, 0, CELL_WIDTH_PX, 40);
			}
		}
		return testRect(0, 0, 0, 0);
	});
}

function allDayCells(): HTMLElement[] {
	return [...document.querySelectorAll<HTMLElement>("[data-slot=event-calendar-all-day-cell]")];
}

describe("EventCalendarWeekView all-day lane", () => {
	it("speaks a given locale and draws custom off days with the consumer's class", (): void => {
		render(
			<CalendarHarness view="week" locale={de} offDays={{ className: "custom-off" }} viewSettings={{ offDays: true }}>
				<EventCalendarWeekView />
			</CalendarHarness>,
		);

		expect(allDayCells().some((cell: HTMLElement): boolean => (cell.getAttribute("aria-label") ?? "").includes("März"))).toBe(true);
		expect(document.querySelector(".custom-off")).not.toBeNull();
	});

	it("reports an all-day slot for a click on an empty cell, and starts an all-day draft from a press", (): void => {
		const onSlotClick = vi.fn<(slot: EventCalendarSlotInfo) => void>();
		const onSelectSlot = vi.fn<(slot: EventCalendarSlotDraft) => void>();
		render(
			<CalendarHarness view="week" onSlotClick={onSlotClick} onSelectSlot={onSelectSlot}>
				<EventCalendarWeekView />
			</CalendarHarness>,
		);
		stubLayout();
		const [sunday, monday] = allDayCells();
		if (sunday === undefined || monday === undefined) {
			throw new Error("no all-day cells");
		}

		act((): void => {
			fireEvent.click(sunday);
		});
		expect(onSlotClick.mock.lastCall?.[LIST_SLOT_INDEX.first]).toMatchObject({ allDay: true });

		act((): void => {
			fireEvent.pointerDown(monday, { pointerId: 1, button: 0, clientX: 150, clientY: 20 });
			fireEvent.pointerMove(window, { pointerId: 1, clientX: 350, clientY: 20 });
			fireEvent.pointerUp(window, { pointerId: 1, clientX: 350, clientY: 20 });
		});
		expect(onSelectSlot.mock.lastCall?.[LIST_SLOT_INDEX.first]).toMatchObject({ allDay: true });
	});

	it("drags an all-day bar along the lane by whole days, drawing its ghost on the way", (): void => {
		const onEventUpdate = vi.fn<OnUpdate>(acceptUpdate);
		render(
			<CalendarHarness view="week" onEventUpdate={onEventUpdate}>
				<EventCalendarWeekView />
			</CalendarHarness>,
		);
		stubLayout();
		const offsite = screen.getByRole("button", { name: /^Offsite/u });

		act((): void => {
			fireEvent.pointerDown(offsite, { pointerId: 2, button: 0, clientX: 350, clientY: 20 });
			fireEvent.pointerMove(window, { pointerId: 2, clientX: 550, clientY: 20 });
		});
		expect(document.querySelector("[data-slot=event-calendar-drag-ghost]")).not.toBeNull();
		act((): void => {
			fireEvent.pointerUp(window, { pointerId: 2, clientX: 550, clientY: 20 });
		});

		expect(onEventUpdate.mock.lastCall?.[LIST_SLOT_INDEX.first]).toMatchObject({ start: new Date("2026-03-20T00:00:00Z") });
	});
});
