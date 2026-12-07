import { describe, expect, it } from "vitest";

import { DEFAULT_QUIET_END_MINUTE, DEFAULT_QUIET_START_MINUTE, isInWindow, localClock, nextDigestAt, quietHoursRelease, type QuietHours } from "../quiet-hours";

describe("the default quiet window", () => {
	it("runs from 22:00 to 07:00 local", () => {
		expect(DEFAULT_QUIET_START_MINUTE).toBe(22 * 60);
		expect(DEFAULT_QUIET_END_MINUTE).toBe(7 * 60);
	});
});

const KL = "Asia/Kuala_Lumpur";
/** 2026-11-02 (a Monday) 14:30 in Kuala Lumpur (UTC+8). */
const MONDAY_AFTERNOON = Date.UTC(2026, 10, 2, 6, 30);
/** 2026-11-02 (a Monday) 23:00 in Kuala Lumpur. */
const MONDAY_NIGHT = Date.UTC(2026, 10, 2, 15, 0);
/** 2026-11-02 (a Monday) 06:00 in Kuala Lumpur. */
const MONDAY_DAWN = Date.UTC(2026, 10, 1, 22, 0);
const NIGHT: QuietHours = { enabled: true, startMinute: 22 * 60, endMinute: 7 * 60, timeZone: KL };

describe("localClock", () => {
	it("reads the minute of the day and the ISO weekday in the person's time zone", () => {
		expect(localClock(MONDAY_AFTERNOON, KL)).toEqual({ minuteOfDay: 14 * 60 + 30, isoWeekday: 1 });
	});
});

describe("isInWindow", () => {
	it("holds nothing for an empty window", () => {
		expect(isInWindow(600, 600, 600)).toBe(false);
	});

	it("reads a daytime window from its start to just before its end", () => {
		expect(isInWindow(600, 540, 1020)).toBe(true);
		expect(isInWindow(1020, 540, 1020)).toBe(false);
		expect(isInWindow(500, 540, 1020)).toBe(false);
	});

	it("reads a night window across midnight", () => {
		expect(isInWindow(23 * 60, NIGHT.startMinute, NIGHT.endMinute)).toBe(true);
		expect(isInWindow(60, NIGHT.startMinute, NIGHT.endMinute)).toBe(true);
		expect(isInWindow(12 * 60, NIGHT.startMinute, NIGHT.endMinute)).toBe(false);
	});
});

describe("quietHoursRelease", () => {
	it("holds nothing when quiet hours are off, or outside the window", () => {
		expect(quietHoursRelease(MONDAY_NIGHT, { ...NIGHT, enabled: false })).toBeNull();
		expect(quietHoursRelease(MONDAY_AFTERNOON, NIGHT)).toBeNull();
	});

	it("holds a notification sent inside the window until it ends", () => {
		expect(quietHoursRelease(MONDAY_NIGHT, NIGHT)).toBe(MONDAY_NIGHT + 8 * 60 * 60_000);
	});
});

describe("nextDigestAt", () => {
	it("sends a daily digest at 08:00 today before it, or tomorrow after it", () => {
		expect(localClock(nextDigestAt(MONDAY_DAWN, KL, "DAILY"), KL)).toEqual({ minuteOfDay: 8 * 60, isoWeekday: 1 });
		expect(localClock(nextDigestAt(MONDAY_AFTERNOON, KL, "DAILY"), KL)).toEqual({ minuteOfDay: 8 * 60, isoWeekday: 2 });
	});

	it("sends a weekly digest on the next Monday at 08:00", () => {
		expect(localClock(nextDigestAt(MONDAY_DAWN, KL, "WEEKLY"), KL)).toEqual({ minuteOfDay: 8 * 60, isoWeekday: 1 });
		const nextWeek = nextDigestAt(MONDAY_AFTERNOON, KL, "WEEKLY");
		expect(localClock(nextWeek, KL)).toEqual({ minuteOfDay: 8 * 60, isoWeekday: 1 });
		expect(nextWeek - MONDAY_AFTERNOON).toBeGreaterThan(6 * 24 * 60 * 60_000);
	});

	it("lands on 08:00 local across a daylight-saving change", () => {
		// 2026-03-08 is the US spring-forward Sunday; the next Monday's digest is still at 08:00 New York time.
		const saturday = Date.UTC(2026, 2, 7, 18, 0);
		expect(localClock(nextDigestAt(saturday, "America/New_York", "WEEKLY"), "America/New_York")).toEqual({ minuteOfDay: 8 * 60, isoWeekday: 1 });
	});

	it("lands on 08:00 local across a two-hour daylight-saving change (regression: it said 09:00)", () => {
		// Antarctica/Troll moves from UTC+0 to UTC+2 at 01:00 UTC on 2026-03-29, the only zone whose clocks jump two hours.
		const troll = "Antarctica/Troll";
		const saturdayDigest = Date.UTC(2026, 2, 28, 8, 0);
		const sunday = nextDigestAt(saturdayDigest, troll, "DAILY");

		expect(localClock(sunday, troll)).toEqual({ minuteOfDay: 8 * 60, isoWeekday: 7 });
		expect(sunday).toBe(Date.UTC(2026, 2, 29, 6, 0));
	});
});
