// @vitest-environment jsdom
// The root's typed adapters and commit rules. A drag whose event the parent removed mid-gesture neither asks
// `canDropEvent` nor `onEventUpdate` about it (they would get an event that no longer exists); an update result that
// moves only the start keeps the rest; a committed move re-keys only the moved event in a wider selection; a slot the
// consumer stops allowing mid-drag is not committed; the api lists nothing for an empty day and converts to the zone.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { parseISO } from "date-fns";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CalendarHarness, ResizeObserverStub, TEST_EVENTS, TEST_NOW, TEST_TIME_ZONE, testRect, type TestEventData } from "@workspace/ui/testing/event-calendar-test-harness";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { EventCalendar, useEventCalendar, type EventCalendarContextValue } from "../event-calendar";
import { EventCalendarMonthView } from "../event-calendar-month-view";
import type { CalendarEvent, EventCalendarProposedUpdate, EventCalendarSlotDraft, EventCalendarUpdateResult } from "../event-calendar-types";

const CELL_SIZE_PX = 100;
const DAYS_PER_WEEK = 7;
/** Standup's cell (Monday 16 March, row 2) and the next day's, in the stubbed layout. */
const STANDUP_X = 150;
const NEXT_DAY_X = 250;
const ROW_Y = 250;
/** Two hours, in milliseconds: the start the adjusting consumer moves an update to. */
const TWO_HOURS_MS = 7_200_000;

type OnUpdate = (update: EventCalendarProposedUpdate<TestEventData>) => EventCalendarUpdateResult;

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

function standup(): HTMLElement {
	const chip = screen.getAllByRole("button", { name: /^Standup/u }).at(0);
	if (chip === undefined) {
		throw new Error("no Standup chip");
	}
	return chip;
}

/** Presses Standup and drags it one day on, leaving the pointer down. */
function dragStandupOneDay(pointerId: number): void {
	act((): void => {
		fireEvent.pointerDown(standup(), { pointerId, button: 0, clientX: STANDUP_X, clientY: ROW_Y });
	});
	act((): void => {
		fireEvent.pointerMove(window, { pointerId, clientX: NEXT_DAY_X, clientY: ROW_Y });
	});
}

function drop(pointerId: number): void {
	act((): void => {
		fireEvent.pointerUp(window, { pointerId, clientX: NEXT_DAY_X, clientY: ROW_Y });
	});
}

function Calendar({
	events,
	onEventUpdate,
	canDropEvent,
}: {
	readonly events: readonly CalendarEvent<TestEventData>[];
	readonly onEventUpdate: OnUpdate;
	readonly canDropEvent: (update: EventCalendarProposedUpdate<TestEventData>) => boolean;
}): React.JSX.Element {
	return (
		<UiKitTestProviders>
			<EventCalendar<TestEventData>
				events={events}
				timeZone={TEST_TIME_ZONE}
				now={TEST_NOW}
				view="month"
				date={TEST_NOW}
				onEventUpdate={onEventUpdate}
				canDropEvent={canDropEvent}>
				<EventCalendarMonthView />
			</EventCalendar>
		</UiKitTestProviders>
	);
}

describe("an event that left mid-gesture", () => {
	it("is neither offered to canDropEvent nor committed through onEventUpdate", (): void => {
		const onEventUpdate = vi.fn<OnUpdate>((): EventCalendarUpdateResult => true);
		const canDropEvent = vi.fn<(update: EventCalendarProposedUpdate<TestEventData>) => boolean>((): boolean => true);
		const { rerender } = render(<Calendar events={TEST_EVENTS} onEventUpdate={onEventUpdate} canDropEvent={canDropEvent} />);
		dragStandupOneDay(1);
		canDropEvent.mockClear();

		rerender(
			<Calendar
				events={TEST_EVENTS.filter((event: CalendarEvent<TestEventData>): boolean => event.id !== "standup")}
				onEventUpdate={onEventUpdate}
				canDropEvent={canDropEvent}
			/>,
		);
		act((): void => {
			fireEvent.pointerMove(window, { pointerId: 1, clientX: NEXT_DAY_X + 1, clientY: ROW_Y });
		});
		drop(1);

		expect(canDropEvent).not.toHaveBeenCalled();
		expect(onEventUpdate).not.toHaveBeenCalled();
	});
});

describe("commit rules", () => {
	it("keeps the rest of an update whose result moves only the start, and re-keys only the moved event in the selection", (): void => {
		const onEventsChange = vi.fn<(events: CalendarEvent<TestEventData>[]) => void>();
		function moveStartOnly(update: EventCalendarProposedUpdate<TestEventData>): EventCalendarUpdateResult {
			return { start: new Date(update.start.getTime() + TWO_HOURS_MS) };
		}
		const reviewKey = `review::${String(parseISO("2026-03-16T09:15:00Z").getTime())}`;
		const standupKey = `standup::${String(parseISO("2026-03-16T09:00:00Z").getTime())}`;
		const onSelectionChange = vi.fn<(selection: { readonly eventKeys: readonly string[] }) => void>();
		render(
			<CalendarHarness
				onEventUpdate={moveStartOnly}
				onEventsChange={onEventsChange}
				onSelectionChange={onSelectionChange}
				selection={{ eventKeys: [reviewKey, standupKey], slot: null }}>
				<EventCalendarMonthView />
			</CalendarHarness>,
		);
		dragStandupOneDay(2);
		drop(2);

		const moved = onEventsChange.mock.lastCall?.at(0)?.find((event: CalendarEvent<TestEventData>): boolean => event.id === "standup");
		// The consumer moved the start two hours past the proposal (Tuesday 09:00); the end and all-day flag stay the proposal's.
		expect(moved?.start.toISOString()).toBe("2026-03-17T11:00:00.000Z");
		expect(moved?.end.toISOString()).toBe("2026-03-17T09:30:00.000Z");
		expect(moved?.allDay).toBe(false);
		const keys = onSelectionChange.mock.lastCall?.at(0)?.eventKeys ?? [];
		expect(keys).toContain(reviewKey);
		expect(keys).not.toContain(standupKey);
	});

	it("keeps the proposed start of an update whose result sets only the end", (): void => {
		const onEventsChange = vi.fn<(events: CalendarEvent<TestEventData>[]) => void>();
		function keepEndAt(update: EventCalendarProposedUpdate<TestEventData>): EventCalendarUpdateResult {
			return { end: new Date(update.end.getTime() + TWO_HOURS_MS) };
		}
		render(
			<CalendarHarness onEventUpdate={keepEndAt} onEventsChange={onEventsChange}>
				<EventCalendarMonthView />
			</CalendarHarness>,
		);
		dragStandupOneDay(4);
		drop(4);

		const moved = onEventsChange.mock.lastCall?.at(0)?.find((event: CalendarEvent<TestEventData>): boolean => event.id === "standup");
		expect(moved?.start.toISOString()).toBe("2026-03-17T09:00:00.000Z");
		expect(moved?.end.toISOString()).toBe("2026-03-17T11:30:00.000Z");
	});

	it("does not commit a slot the consumer stopped allowing mid-drag", (): void => {
		let allowed = true;
		function canSelectSlot(): boolean {
			return allowed;
		}
		const onSelectSlot = vi.fn<(slot: EventCalendarSlotDraft) => void>();
		render(
			<CalendarHarness canSelectSlot={canSelectSlot} onSelectSlot={onSelectSlot}>
				<EventCalendarMonthView />
			</CalendarHarness>,
		);
		const cell = document.querySelectorAll<HTMLElement>("[data-slot=event-calendar-month-cell]").item(DAYS_PER_WEEK + 3);
		act((): void => {
			fireEvent.pointerDown(cell, { pointerId: 3, button: 0, clientX: 350, clientY: 150 });
		});
		act((): void => {
			fireEvent.pointerMove(window, { pointerId: 3, clientX: 450, clientY: 150 });
		});
		allowed = false;
		act((): void => {
			fireEvent.pointerUp(window, { pointerId: 3, clientX: 450, clientY: 150 });
		});

		expect(onSelectSlot).not.toHaveBeenCalled();
	});
});

describe("the api", () => {
	it("lists nothing for a day without events, and converts an instant to the calendar's zone", (): void => {
		const seen: EventCalendarContextValue[] = [];
		function Probe(): null {
			seen.push(useEventCalendar());
			return null;
		}
		render(
			<CalendarHarness>
				<Probe />
			</CalendarHarness>,
		);
		const api = seen.at(-1)?.api;

		expect(api?.getOccurrencesForDay(parseISO("2026-01-01T12:00:00Z"))).toEqual([]);
		expect(api?.toZoned(TEST_NOW).getTime()).toBe(TEST_NOW.getTime());
	});
});
