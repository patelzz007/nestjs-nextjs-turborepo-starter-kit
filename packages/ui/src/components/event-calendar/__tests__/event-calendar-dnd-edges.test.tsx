// @vitest-environment jsdom
// The pointer gestures where the pointer leaves the grid. A press on a bar outside every day cell starts no drag; a
// drag or a drag-create whose pointer wanders off the grid keeps its last proposal, and a second move to the same spot
// changes nothing; a key other than Escape does not cancel a drag; a create in a resource column carries its
// resource. Through the public gesture hook, a resize of an event that may not resize is refused as disabled, and a
// timed create pressed outside any time column starts nothing.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { parseISO } from "date-fns";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CalendarHarness, ResizeObserverStub, testRect, type TestEventData } from "@workspace/ui/testing/event-calendar-test-harness";
import { EventCalendarViewContext, type EventCalendarViewContextValue } from "../event-calendar";
import { useEventCalendarGestures } from "../event-calendar-dnd";
import { EventCalendarMonthView } from "../event-calendar-month-view";
import { EventCalendarResourceView } from "../event-calendar-resource-view";
import type {
	CalendarEvent,
	EventCalendarDragBlockedInfo,
	EventCalendarOccurrence,
	EventCalendarProposedUpdate,
	EventCalendarResource,
	EventCalendarSegment,
	EventCalendarSlotDraft,
	EventCalendarUpdateResult,
} from "../event-calendar-types";

const CELL_SIZE_PX = 100;
const DAYS_PER_WEEK = 7;
const COLUMN_WIDTH_PX = 100;
/** 1px per minute: a full-day column is 1440px tall. */
const COLUMN_HEIGHT_PX = 1440;
/** Far below every cell of the stubbed grid. */
const OFF_GRID_Y = 5000;

const MONTH_VIEW: EventCalendarViewContextValue = { view: "month" };

const FIXED_LENGTH: CalendarEvent<TestEventData> = {
	id: "fixed",
	title: "Fixed length",
	start: parseISO("2026-03-17T12:00:00Z"),
	end: parseISO("2026-03-17T13:00:00Z"),
	resizable: false,
	data: { owner: "hal" },
};

const FIXED_SEGMENT: EventCalendarSegment = {
	occurrence: {
		key: `fixed::${String(FIXED_LENGTH.start.getTime())}`,
		eventId: FIXED_LENGTH.id,
		event: FIXED_LENGTH,
		start: FIXED_LENGTH.start,
		end: FIXED_LENGTH.end,
		allDay: false,
		isRecurring: false,
	},
	day: parseISO("2026-03-17T00:00:00Z"),
	isStart: true,
	isEnd: true,
	continuesBefore: false,
	continuesAfter: false,
};

const RESOURCES: readonly EventCalendarResource[] = [{ id: "a", title: "Room A" }];
const BOOKING_DATE = parseISO("2026-03-16T08:00:00Z");

type OnUpdate = (update: EventCalendarProposedUpdate<TestEventData>) => EventCalendarUpdateResult;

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
		if (this.dataset.slot === "event-calendar-month-cell") {
			const cells = [...document.querySelectorAll("[data-slot=event-calendar-month-cell]")];
			const index = cells.indexOf(this);
			return testRect((index % DAYS_PER_WEEK) * CELL_SIZE_PX, Math.floor(index / DAYS_PER_WEEK) * CELL_SIZE_PX, CELL_SIZE_PX, CELL_SIZE_PX);
		}
		return testRect(0, 0, 0, 0);
	});
});

afterEach((): void => {
	cleanup();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

function chip(name: RegExp): HTMLElement {
	const found = screen.getAllByRole("button", { name }).at(0);
	if (found === undefined) {
		throw new Error(`no chip ${String(name)}`);
	}
	return found;
}

function step(action: () => void): void {
	act((): void => {
		action();
	});
}

function ghost(): HTMLElement | null {
	return document.querySelector<HTMLElement>("[data-slot=event-calendar-drag-ghost]");
}

describe("pointers leaving the month grid", () => {
	it("starts no drag from a bar pressed outside every day cell", (): void => {
		render(
			<CalendarHarness>
				<EventCalendarMonthView />
			</CalendarHarness>,
		);
		step((): void => {
			fireEvent.pointerDown(chip(/^Offsite/u), { pointerId: 1, button: 0, clientX: 450, clientY: OFF_GRID_Y });
		});
		step((): void => {
			fireEvent.pointerMove(window, { pointerId: 1, clientX: 550, clientY: OFF_GRID_Y });
		});

		expect(ghost()).toBeNull();
	});

	it("keeps a drag's last proposal off the grid, ignores a repeat move and a key that is not Escape, then commits", (): void => {
		const onEventUpdate = vi.fn<OnUpdate>((): EventCalendarUpdateResult => true);
		render(
			<CalendarHarness onEventUpdate={onEventUpdate}>
				<EventCalendarMonthView />
			</CalendarHarness>,
		);
		step((): void => {
			fireEvent.pointerDown(chip(/^Standup/u), { pointerId: 2, button: 0, clientX: 150, clientY: 250 });
		});
		step((): void => {
			fireEvent.pointerMove(window, { pointerId: 2, clientX: 250, clientY: 250 });
		});
		const proposal = ghost()?.getAttribute("style");
		step((): void => {
			fireEvent.pointerMove(window, { pointerId: 2, clientX: 251, clientY: 250 });
			fireEvent.pointerMove(window, { pointerId: 2, clientX: 250, clientY: OFF_GRID_Y });
			fireEvent.keyDown(window, { key: "Shift" });
		});
		expect(ghost()?.getAttribute("style")).toBe(proposal);

		step((): void => {
			fireEvent.pointerUp(window, { pointerId: 2, clientX: 250, clientY: OFF_GRID_Y });
		});
		expect(onEventUpdate).toHaveBeenCalledTimes(1);
	});

	it("keeps a drag-create's last day when the pointer leaves the grid", (): void => {
		const onSelectSlot = vi.fn<(slot: EventCalendarSlotDraft) => void>();
		render(
			<CalendarHarness onSelectSlot={onSelectSlot}>
				<EventCalendarMonthView />
			</CalendarHarness>,
		);
		const cell = document.querySelectorAll<HTMLElement>("[data-slot=event-calendar-month-cell]").item(DAYS_PER_WEEK + 3);
		step((): void => {
			fireEvent.pointerDown(cell, { pointerId: 3, button: 0, clientX: 350, clientY: 150 });
		});
		step((): void => {
			fireEvent.pointerMove(window, { pointerId: 3, clientX: 450, clientY: 150 });
			fireEvent.pointerMove(window, { pointerId: 3, clientX: 450, clientY: OFF_GRID_Y });
		});
		step((): void => {
			fireEvent.pointerUp(window, { pointerId: 3, clientX: 450, clientY: OFF_GRID_Y });
		});

		expect(onSelectSlot).toHaveBeenCalledTimes(1);
	});
});

describe("a create in a resource column", () => {
	it("carries the column's resource", (): void => {
		const onSelectSlot = vi.fn<(slot: EventCalendarSlotDraft) => void>();
		render(
			<CalendarHarness view="resource" date={BOOKING_DATE} events={[]} resources={RESOURCES} onSelectSlot={onSelectSlot}>
				<EventCalendarResourceView showAllDay={false} />
			</CalendarHarness>,
		);
		const column = document.querySelector<HTMLElement>("[data-slot=event-calendar-day-column]");
		if (column === null) {
			throw new Error("no column");
		}
		step((): void => {
			fireEvent.pointerDown(column, { pointerId: 4, button: 0, clientX: 50, clientY: 600 });
		});
		step((): void => {
			fireEvent.pointerMove(window, { pointerId: 4, clientX: 50, clientY: 700 });
		});
		step((): void => {
			fireEvent.pointerUp(window, { pointerId: 4, clientX: 50, clientY: 700 });
		});

		expect(onSelectSlot).toHaveBeenCalledWith(expect.objectContaining({ resourceId: "a" }));
	});
});

/** Drives the public gesture hook from plain buttons, as a consumer's own part would. */
function GestureProbe(): React.JSX.Element {
	const gestures = useEventCalendarGestures();
	const resize = React.useCallback(
		(event: React.PointerEvent<HTMLButtonElement>): void => {
			gestures.beginResize(event, FIXED_SEGMENT, "end");
		},
		[gestures],
	);
	const create = React.useCallback(
		(event: React.PointerEvent<HTMLButtonElement>): void => {
			gestures.beginCreate(event, FIXED_SEGMENT.day, false);
		},
		[gestures],
	);
	return (
		<>
			<button type="button" onPointerDown={resize}>
				Resize fixed
			</button>
			<button type="button" onPointerDown={create}>
				Create off grid
			</button>
		</>
	);
}

describe("the public gesture hook", () => {
	it("refuses a resize of an event that may not resize, and starts no timed create off every time column", (): void => {
		const onDragBlocked = vi.fn<(occurrence: EventCalendarOccurrence<TestEventData>, info: EventCalendarDragBlockedInfo) => void>();
		const onSelectSlot = vi.fn<(slot: EventCalendarSlotDraft) => void>();
		render(
			<CalendarHarness events={[FIXED_LENGTH]} onDragBlocked={onDragBlocked} onSelectSlot={onSelectSlot}>
				<EventCalendarViewContext.Provider value={MONTH_VIEW}>
					<GestureProbe />
				</EventCalendarViewContext.Provider>
			</CalendarHarness>,
		);

		step((): void => {
			fireEvent.pointerDown(screen.getByRole("button", { name: "Resize fixed" }), { pointerId: 5, button: 0, clientX: 0, clientY: 0 });
		});
		step((): void => {
			fireEvent.pointerMove(window, { pointerId: 5, clientX: 50, clientY: 0 });
			fireEvent.pointerUp(window, { pointerId: 5, clientX: 50, clientY: 0 });
		});
		expect(onDragBlocked).toHaveBeenCalledWith(expect.objectContaining({ eventId: "fixed" }), { gesture: "resize", reason: "disabled" });

		step((): void => {
			fireEvent.pointerDown(screen.getByRole("button", { name: "Create off grid" }), { pointerId: 6, button: 0, clientX: 0, clientY: 0 });
		});
		step((): void => {
			fireEvent.pointerMove(window, { pointerId: 6, clientX: 0, clientY: 300 });
			fireEvent.pointerUp(window, { pointerId: 6, clientX: 0, clientY: 300 });
		});
		expect(onSelectSlot).not.toHaveBeenCalled();
	});
});
