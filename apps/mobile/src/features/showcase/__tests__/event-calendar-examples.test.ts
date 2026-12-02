import type { EventCalendarOccurrence } from "@workspace/ui-kit-logic";

import { renderTrackChip } from "../examples/event-calendar/event-calendar-4";
import { atHour, SAMPLE_CLOCK, SAMPLE_NOW, SAMPLE_WEEKDAY, sampleDay } from "../examples/event-calendar/event-calendar-sample";

describe("event-calendar-4's chips", () => {
	function occurrenceOf(data: string | undefined): EventCalendarOccurrence {
		const start = sampleDay(1);
		const event = { id: "e", title: "Kick-off", start, end: start, allDay: true, ...(data === undefined ? {} : { data }) };
		return { key: "e::0", eventId: "e", event, start, end: start, allDay: true, isRecurring: false };
	}

	it("draws a track's own chip, and leaves an event of no known track to the calendar's chip", () => {
		expect(renderTrackChip(occurrenceOf("design"))).not.toBeUndefined();
		expect(renderTrackChip(occurrenceOf("finance"))).toBeUndefined();
		expect(renderTrackChip(occurrenceOf(undefined))).toBeUndefined();
	});
});

describe("the EventCalendar examples' sample", () => {
	it("counts hours, fractions included, from the sample Sunday on this device", () => {
		expect(atHour(0, 0)).toEqual(new Date(2026, 5, 14));
		expect(atHour(SAMPLE_WEEKDAY, 10.5)).toEqual(new Date(2026, 5, 17, 10, 30));
		expect(sampleDay(1)).toEqual(new Date(2026, 5, 15));
	});

	it("runs on a fixed clock at 09:30 on the sample Wednesday", () => {
		expect(SAMPLE_NOW.getDay()).toBe(3);
		expect(SAMPLE_CLOCK.nowEpochMs()).toBe(new Date(2026, 5, 17, 9, 30).getTime());
	});
});
