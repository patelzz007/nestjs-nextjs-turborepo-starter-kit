// @vitest-environment jsdom
// What the calendar does with the consumer's answer to a proposed update. An adjustment object overrides the parts it
// names (the rest stay as proposed); `false` refuses the change; and a selected event that moves keeps its selection
// under its new occurrence key, while an unselected one leaves the selection alone.
import { LIST_SLOT_INDEX } from "@workspace/shared";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { parseISO } from "date-fns";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CalendarHarness, ResizeObserverStub } from "@workspace/ui/testing/event-calendar-test-harness";
import { EventCalendarWeekView } from "../event-calendar-time-grid";
import type { CalendarEvent, EventCalendarProposedUpdate, EventCalendarSelection, EventCalendarUpdateResult } from "../event-calendar-types";
import type { TestEventData } from "@workspace/ui/testing/event-calendar-test-harness";

type OnUpdate = (update: EventCalendarProposedUpdate) => EventCalendarUpdateResult;
type OnEvents = (events: CalendarEvent<TestEventData>[]) => void;

/** Standup's occurrence key: its id and its start. */
const STANDUP_KEY = `standup::${String(parseISO("2026-03-16T09:00:00Z").getTime())}`;

beforeEach((): void => {
	vi.stubGlobal("ResizeObserver", ResizeObserverStub);
});

afterEach((): void => {
	cleanup();
	vi.unstubAllGlobals();
});

/** One keyboard step forward on Standup: Alt+ArrowDown moves a timed event by one snap. */
function nudgeStandup(): void {
	act((): void => {
		fireEvent.keyDown(screen.getByRole("button", { name: /^Standup/u }), { key: "ArrowDown", altKey: true });
	});
}

function snapTo(start: string): OnUpdate {
	return (): EventCalendarUpdateResult => ({ start: parseISO(start) });
}

function refuse(): EventCalendarUpdateResult {
	return false;
}

describe("EventCalendar update results", () => {
	it("applies an adjustment over the proposal, keeping what it leaves out", (): void => {
		const onEventsChange = vi.fn<OnEvents>();
		render(
			<CalendarHarness view="week" onEventUpdate={snapTo("2026-03-16T08:00:00Z")} onEventsChange={onEventsChange}>
				<EventCalendarWeekView />
			</CalendarHarness>,
		);

		nudgeStandup();

		const committed = onEventsChange.mock.lastCall?.[LIST_SLOT_INDEX.first].find((event: CalendarEvent<TestEventData>): boolean => event.id === "standup");
		expect(committed?.start).toEqual(parseISO("2026-03-16T08:00:00Z"));
		expect(committed?.end).toEqual(parseISO("2026-03-16T09:45:00Z"));
		expect(committed?.allDay).toBe(false);
	});

	it("commits nothing the consumer refuses", (): void => {
		const onEventsChange = vi.fn<OnEvents>();
		render(
			<CalendarHarness view="week" onEventUpdate={refuse} onEventsChange={onEventsChange}>
				<EventCalendarWeekView />
			</CalendarHarness>,
		);

		nudgeStandup();

		expect(onEventsChange).not.toHaveBeenCalled();
	});

	it("carries a selected event's selection to its new key, and leaves the selection alone for an unselected one", (): void => {
		const onSelectionChange = vi.fn<(selection: EventCalendarSelection) => void>();
		const { unmount } = render(
			<CalendarHarness view="week" selection={{ eventKeys: [STANDUP_KEY], slot: null }} onSelectionChange={onSelectionChange}>
				<EventCalendarWeekView />
			</CalendarHarness>,
		);

		nudgeStandup();
		const carried = onSelectionChange.mock.lastCall?.[LIST_SLOT_INDEX.first];
		expect(carried?.eventKeys).toHaveLength(1);
		expect(carried?.eventKeys).not.toContain(STANDUP_KEY);
		unmount();

		onSelectionChange.mockClear();
		render(
			<CalendarHarness view="week" selection={{ eventKeys: ["review::0"], slot: null }} onSelectionChange={onSelectionChange}>
				<EventCalendarWeekView />
			</CalendarHarness>,
		);
		nudgeStandup();
		expect(onSelectionChange).not.toHaveBeenCalled();
	});
});
