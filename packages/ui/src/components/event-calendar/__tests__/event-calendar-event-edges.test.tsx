// @vitest-environment jsdom
// The event chip at its edges. Its hook needs a chip around it; an agenda row marks a recurring event and starts no
// drag; a preview chip (the drag clone) takes a caller's style but ignores presses, clicks and double clicks; and a
// keyboard stretch of an event that may move but not resize is refused as disabled.
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { parseISO } from "date-fns";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CalendarHarness, ResizeObserverStub, type TestEventData } from "@workspace/ui/testing/event-calendar-test-harness";
import { EventCalendarViewContext, type EventCalendarViewContextValue } from "../event-calendar";
import { EventCalendarAgendaView } from "../event-calendar-agenda-view";
import { EventCalendarEvent, useEventCalendarEventChip } from "../event-calendar-event";
import { EventCalendarMonthView } from "../event-calendar-month-view";
import type { CalendarEvent, EventCalendarDragBlockedInfo, EventCalendarOccurrence, EventCalendarSegment } from "../event-calendar-types";

const DAILY: CalendarEvent<TestEventData> = {
	id: "daily",
	title: "Daily sync",
	start: parseISO("2026-03-16T08:00:00Z"),
	end: parseISO("2026-03-16T08:15:00Z"),
	recurrence: { freq: "daily", count: 2 },
	data: { owner: "gus" },
};

const FIXED_LENGTH: CalendarEvent<TestEventData> = {
	id: "fixed",
	title: "Fixed length",
	start: parseISO("2026-03-17T12:00:00Z"),
	end: parseISO("2026-03-17T13:00:00Z"),
	resizable: false,
	data: { owner: "hal" },
};

const PREVIEW_OCCURRENCE: EventCalendarOccurrence = {
	key: `fixed::${String(FIXED_LENGTH.start.getTime())}`,
	eventId: FIXED_LENGTH.id,
	event: FIXED_LENGTH,
	start: FIXED_LENGTH.start,
	end: FIXED_LENGTH.end,
	allDay: false,
	isRecurring: false,
};

const PREVIEW_SEGMENT: EventCalendarSegment = {
	occurrence: PREVIEW_OCCURRENCE,
	day: parseISO("2026-03-17T00:00:00Z"),
	isStart: true,
	isEnd: true,
	continuesBefore: false,
	continuesAfter: false,
};

const MONTH_VIEW: EventCalendarViewContextValue = { view: "month" };

/** The caller's own width for the preview chip. */
const PREVIEW_STYLE = { width: "10px" };

beforeEach((): void => {
	vi.stubGlobal("ResizeObserver", ResizeObserverStub);
});

afterEach((): void => {
	cleanup();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

describe("EventCalendarEvent edges", () => {
	it("needs a chip around its hook", (): void => {
		expect((): void => {
			renderHook(useEventCalendarEventChip);
		}).toThrow("useEventCalendarEventChip must be used within <EventCalendarEvent>");
	});

	it("marks a recurring agenda row and starts no drag from it", (): void => {
		render(
			<CalendarHarness view="agenda" events={[DAILY]} date={DAILY.start}>
				<EventCalendarAgendaView />
			</CalendarHarness>,
		);
		const [row] = screen.getAllByRole("button", { name: /Daily sync/u });
		if (row === undefined) {
			throw new Error("no agenda row");
		}
		expect(row.hasAttribute("data-recurring")).toBe(true);
		expect(row.querySelector("svg")).not.toBeNull();

		act((): void => {
			fireEvent.pointerDown(row, { pointerId: 1, button: 0 });
			fireEvent.pointerMove(window, { pointerId: 1, clientX: 200, clientY: 200 });
		});
		expect(document.querySelector("[data-slot=event-calendar-drag-ghost]")).toBeNull();
		act((): void => {
			fireEvent.pointerUp(window, { pointerId: 1 });
		});
	});

	it("takes a caller's style on a preview chip and ignores its presses", (): void => {
		const onEventClick = vi.fn<() => void>();
		const onEventDoubleClick = vi.fn<() => void>();
		render(
			<CalendarHarness events={[FIXED_LENGTH]} onEventClick={onEventClick} onEventDoubleClick={onEventDoubleClick}>
				<EventCalendarViewContext.Provider value={MONTH_VIEW}>
					<EventCalendarEvent segment={PREVIEW_SEGMENT} preview style={PREVIEW_STYLE} />
				</EventCalendarViewContext.Provider>
			</CalendarHarness>,
		);
		const chip = document.querySelector<HTMLElement>("[data-slot=event-calendar-event]");
		if (chip === null) {
			throw new Error("no preview chip");
		}
		expect(chip.style.width).toBe(PREVIEW_STYLE.width);

		act((): void => {
			fireEvent.pointerDown(chip, { pointerId: 2, button: 0 });
			fireEvent.click(chip);
			fireEvent.doubleClick(chip);
		});

		expect(onEventClick).not.toHaveBeenCalled();
		expect(onEventDoubleClick).not.toHaveBeenCalled();
	});

	it("refuses a keyboard stretch of an event that may move but not resize, as disabled", (): void => {
		const onDragBlocked = vi.fn<(occurrence: EventCalendarOccurrence<TestEventData>, info: EventCalendarDragBlockedInfo) => void>();
		render(
			<CalendarHarness events={[FIXED_LENGTH]} onDragBlocked={onDragBlocked}>
				<EventCalendarMonthView />
			</CalendarHarness>,
		);
		const [chip] = screen.getAllByRole("button", { name: /^Fixed length/u });
		if (chip === undefined) {
			throw new Error("no chip");
		}

		act((): void => {
			fireEvent.keyDown(chip, { key: "ArrowRight", altKey: true, shiftKey: true });
		});

		expect(onDragBlocked).toHaveBeenCalledWith(expect.objectContaining({ eventId: "fixed" }), { gesture: "resize", reason: "disabled" });
	});
});
