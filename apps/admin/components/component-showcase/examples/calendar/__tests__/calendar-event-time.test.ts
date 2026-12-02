import { describe, expect, it } from "vitest";

import { formatEventTime } from "@/components/component-showcase/examples/calendar/calendar-22";

describe("calendar-22 event time", (): void => {
	it("gives a same-day event its date once, then both times", (): void => {
		expect(formatEventTime(new Date("2026-01-24T10:00:00"), new Date("2026-01-24T11:30:00"))).toBe("Jan 24, 10:00 AM – 11:30 AM");
	});

	it("gives an event that runs into another day both full ends", (): void => {
		expect(formatEventTime(new Date("2026-01-24T22:00:00"), new Date("2026-01-25T01:00:00"))).toBe("Jan 24, 10:00 PM – Jan 25, 1:00 AM");
	});
});
