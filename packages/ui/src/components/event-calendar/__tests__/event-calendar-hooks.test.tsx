// @vitest-environment jsdom
// The calendar's public hooks and typed callbacks. `useEventCalendarSettings` reads the resolved settings and
// `useEventCalendarOccurrences` narrows to a range; the view context refuses outside a view. A consumer's priority,
// order and recurrence callbacks receive the events as the consumer typed them.
import { cleanup, render, screen } from "@testing-library/react";
import { parseISO } from "date-fns";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CalendarHarness, ResizeObserverStub, type TestEventData } from "@workspace/ui/testing/event-calendar-test-harness";
import { useEventCalendarOccurrences, useEventCalendarSettings, useEventCalendarViewContext } from "../event-calendar";
import { EventCalendarMonthView } from "../event-calendar-month-view";
import type { CalendarEvent, EventCalendarDateRange, EventCalendarOccurrence } from "../event-calendar-types";

beforeEach((): void => {
	vi.stubGlobal("ResizeObserver", ResizeObserverStub);
});

afterEach((): void => {
	cleanup();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

/** One day, for a recurrence that repeats daily. */
const DAY_MS = 24 * 60 * 60 * 1000;

const MONDAY: EventCalendarDateRange = { start: parseISO("2026-03-16T00:00:00Z"), end: parseISO("2026-03-17T00:00:00Z") };

function Probe(): React.JSX.Element {
	const settings = useEventCalendarSettings();
	const monday = useEventCalendarOccurrences(MONDAY);
	const all = useEventCalendarOccurrences();
	return <output data-testid="probe">{`${settings.timeZone}|${String(monday.length)}|${String(all.length)}`}</output>;
}

function OutsideView(): React.JSX.Element {
	useEventCalendarViewContext();
	return <span />;
}

describe("event calendar hooks", () => {
	it("reads the settings and the occurrences, narrowed to a range", (): void => {
		render(
			<CalendarHarness>
				<Probe />
			</CalendarHarness>,
		);
		const [zone, monday, all] = screen.getByTestId("probe").textContent.split("|");
		expect(zone).toBe("UTC");
		expect(Number(monday)).toBe(2);
		expect(Number(all)).toBeGreaterThan(Number(monday));
	});

	it("refuses the view context outside a view", (): void => {
		vi.spyOn(console, "error").mockImplementation((): void => undefined);
		expect((): void => {
			render(
				<CalendarHarness>
					<OutsideView />
				</CalendarHarness>,
			);
		}).toThrow("useEventCalendarViewContext must be used inside a calendar view");
	});

	it("hands the consumer's priority, order and recurrence callbacks typed events", (): void => {
		const priority = vi.fn((event: CalendarEvent<TestEventData>): number => (event.data?.owner === "ana" ? 1 : 0));
		const order = vi.fn((left: EventCalendarOccurrence<TestEventData>, right: EventCalendarOccurrence<TestEventData>): number =>
			left.event.title.localeCompare(right.event.title),
		);
		const occurrences = vi.fn((event: CalendarEvent<TestEventData>, range: EventCalendarDateRange): readonly EventCalendarDateRange[] | null =>
			event.id === "standup"
				? [
						{ start: event.start, end: event.end },
						{ start: new Date(event.start.getTime() + DAY_MS), end: new Date(event.end.getTime() + DAY_MS) },
					].filter((entry): boolean => entry.start < range.end)
				: null,
		);
		render(
			<CalendarHarness getEventPriority={priority} eventOrder={order} getOccurrences={occurrences}>
				<EventCalendarMonthView />
			</CalendarHarness>,
		);
		expect(occurrences).toHaveBeenCalled();
		expect(priority.mock.calls.every(([event]): boolean => event.data !== undefined)).toBe(true);
		expect(screen.getAllByRole("button", { name: /^Standup/u }).length).toBeGreaterThanOrEqual(2);
	});
});
