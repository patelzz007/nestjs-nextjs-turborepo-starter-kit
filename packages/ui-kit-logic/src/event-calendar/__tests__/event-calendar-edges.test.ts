// @vitest-environment node
// Edge cases of the calendar's layout and recurrence engines: ties in the orderings, a bar carried over from an
// earlier week, a zero-length event at midnight, and the guards against a view the types rule out.
import { enGB } from "date-fns/locale";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { EVENT_CALENDAR_LABELS_EN, makeDefaultFunctions } from "../event-calendar-i18n";
import {
	buildEventIndex,
	defaultEventOrder,
	getViewDateRange,
	packTimedSegments,
	packWeekRowLanes,
	segmentOccurrence,
	stepDate,
	type ViewRangeOptions,
} from "../event-calendar-lib";
import { expandRecurrence, parseRRuleString } from "../event-calendar-recurrence";
import type { CalendarEvent, CalendarView, EventCalendarOccurrence, EventCalendarSegment } from "../event-calendar-types";

const UTC = "UTC";
const OPTIONS: ViewRangeOptions = { timeZone: UTC, weekStartsOn: 1, dayCount: 3, agendaDayCount: 14, fixedWeeks: true };
const MONDAY = new Date("2026-03-16T00:00:00Z");
const NEXT_MONDAY = new Date("2026-03-23T00:00:00Z");

function occurrence(id: string, start: string, end: string, allDay = false): EventCalendarOccurrence {
	const event: CalendarEvent = { id, title: id, start: new Date(start), end: new Date(end), allDay };
	return { key: `${id}::${String(event.start.getTime())}`, eventId: id, event, start: event.start, end: event.end, allDay, isRecurring: false };
}

function timed(id: string, startMin: number, endMin: number): EventCalendarSegment {
	return {
		occurrence: occurrence(id, "2026-03-16T00:00:00Z", "2026-03-16T01:00:00Z"),
		day: MONDAY,
		isStart: true,
		isEnd: true,
		continuesBefore: false,
		continuesAfter: false,
		startMin,
		endMin,
	};
}

describe("a view the types rule out", () => {
	const unknownView = z.custom<CalendarView>(() => true).parse("year");

	it("is refused by the range, the stepper and the title", () => {
		expect(() => getViewDateRange(unknownView, MONDAY, OPTIONS)).toThrow("Unhandled calendar view");
		expect(() => stepDate(unknownView, MONDAY, 1, OPTIONS)).toThrow("Unhandled calendar view");
		const { formatTitle } = makeDefaultFunctions(EVENT_CALENDAR_LABELS_EN);
		expect(() => formatTitle(unknownView, { date: MONDAY, activeRange: { start: MONDAY, end: NEXT_MONDAY }, visibleRange: { start: MONDAY, end: NEXT_MONDAY } })).toThrow(
			"Unhandled calendar view",
		);
	});
});

describe("titles and steps", () => {
	it("formats a title in the given locale", () => {
		const { formatTitle } = makeDefaultFunctions(EVENT_CALENDAR_LABELS_EN);
		expect(
			formatTitle("month", { date: MONDAY, activeRange: { start: MONDAY, end: NEXT_MONDAY }, visibleRange: { start: MONDAY, end: NEXT_MONDAY }, locale: enGB }),
		).toContain("2026");
	});

	it("steps a mid-month date to the same day of the next month", () => {
		expect(new Date(stepDate("month", new Date("2026-03-10T12:00:00Z"), 1, OPTIONS).getTime()).toISOString()).toBe("2026-04-10T12:00:00.000Z");
	});
});

describe("layout ties and carried bars", () => {
	it("gives a zero-length event at midnight one segment", () => {
		const point = occurrence("p", "2026-03-17T00:00:00Z", "2026-03-17T00:00:00Z");
		expect(segmentOccurrence(point, { start: MONDAY, end: NEXT_MONDAY }, UTC)).toHaveLength(1);
	});

	it("widens an event into a free column to its right", () => {
		const packed = packTimedSegments([timed("a", 0, 120), timed("b", 10, 60), timed("c", 20, 50), timed("d", 70, 120)]);
		expect(packed.find((segment) => segment.occurrence.eventId === "d")).toMatchObject({ column: 1, columnSpan: 2 });
	});

	it("orders same-start timed events longer first, then by key", () => {
		const packed = packTimedSegments([timed("b", 540, 600), timed("a", 540, 600), timed("c", 540, 570)]);
		expect(packed.map((segment) => segment.occurrence.eventId)).toEqual(["a", "b", "c"]);
		expect(
			defaultEventOrder(occurrence("b", "2026-03-16T09:00:00Z", "2026-03-16T10:00:00Z"), occurrence("a", "2026-03-16T09:00:00Z", "2026-03-16T10:00:00Z")),
		).toBeGreaterThan(0);
	});

	it("orders bars by column, longer first, then key, and keeps a bar carried in from an earlier week open at its start", () => {
		const range = { start: MONDAY, end: NEXT_MONDAY };
		const segments = [
			...segmentOccurrence(occurrence("y", "2026-03-17T00:00:00Z", "2026-03-18T00:00:00Z", true), range, UTC),
			...segmentOccurrence(occurrence("x", "2026-03-17T00:00:00Z", "2026-03-18T00:00:00Z", true), range, UTC),
			...segmentOccurrence(occurrence("w", "2026-03-17T00:00:00Z", "2026-03-19T00:00:00Z", true), range, UTC),
			...segmentOccurrence(occurrence("carried", "2026-03-12T00:00:00Z", "2026-03-18T00:00:00Z", true), range, UTC),
		];
		const bars = packWeekRowLanes(segments, 0, MONDAY, UTC);
		expect(bars.map((bar) => bar.occurrence.eventId)).toEqual(["carried", "w", "x", "y"]);
		expect(bars.at(0)).toMatchObject({ isStart: false, colStart: 0, colSpan: 2 });
	});

	it("builds the week rows of a two-week range in order", () => {
		const events: CalendarEvent[] = [
			{ id: "late", title: "Late", start: new Date("2026-03-24T00:00:00Z"), end: new Date("2026-03-26T00:00:00Z"), allDay: true },
			{ id: "early", title: "Early", start: new Date("2026-03-17T00:00:00Z"), end: new Date("2026-03-19T00:00:00Z"), allDay: true },
		];
		const index = buildEventIndex(events, { start: MONDAY, end: new Date("2026-03-30T00:00:00Z") }, { timeZone: UTC, weekStartsOn: 1 });
		expect(index.weekRows.map((row) => row.rowIndex)).toEqual([0, 1]);
	});
});

describe("recurrence edges", () => {
	it("refuses an UNTIL it cannot place in the given zone", () => {
		expect(() => parseRRuleString("FREQ=DAILY;UNTIL=20260401T000000", "Not/AZone")).toThrow("UNTIL=");
	});

	it("repeats a yearly rule by weekday alone in the start's month", () => {
		const event: CalendarEvent = {
			id: "y",
			title: "Yearly",
			start: new Date("2026-03-02T09:00:00Z"),
			end: new Date("2026-03-02T10:00:00Z"),
			recurrence: "FREQ=YEARLY;BYDAY=1MO;COUNT=2",
		};
		const instances = expandRecurrence(event, { start: new Date("2026-01-01T00:00:00Z"), end: new Date("2028-01-01T00:00:00Z") }, { timeZone: UTC });
		expect(instances.map((instance) => instance.start.toISOString().slice(0, 10))).toEqual(["2026-03-02", "2027-03-01"]);
	});
});
