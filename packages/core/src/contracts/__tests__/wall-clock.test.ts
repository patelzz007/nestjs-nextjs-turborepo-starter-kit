import { describe, expect, it } from "vitest";

import { instantOfWallClock, localDateInTimeZone, wallClockAsUtcMs, wallClockDateInTimeZone } from "../wall-clock";

const KUALA_LUMPUR = "Asia/Kuala_Lumpur";
const NEW_YORK = "America/New_York";
/** 2026-01-01T00:00:00Z. */
const NEW_YEAR_UTC = Date.UTC(2026, 0, 1);
const HOUR_MS = 3_600_000;
const KUALA_LUMPUR_OFFSET_HOURS = 8;

describe("wall-clock conversions", () => {
	it("reads the local wall clock of an instant, encoded as UTC", () => {
		expect(wallClockAsUtcMs(NEW_YEAR_UTC, KUALA_LUMPUR)).toBe(NEW_YEAR_UTC + KUALA_LUMPUR_OFFSET_HOURS * HOUR_MS);
		expect(wallClockAsUtcMs(NEW_YEAR_UTC, "UTC")).toBe(NEW_YEAR_UTC);
	});

	it("turns a local wall-clock reading back into its instant", () => {
		expect(instantOfWallClock(NEW_YEAR_UTC, KUALA_LUMPUR)).toBe(NEW_YEAR_UTC - KUALA_LUMPUR_OFFSET_HOURS * HOUR_MS);
	});

	it("finds the instant across a DST change (New York, spring forward on 2026-03-08)", () => {
		const localNoon = Date.UTC(2026, 2, 8, 12);
		const instant = instantOfWallClock(localNoon, NEW_YORK);

		expect(wallClockAsUtcMs(instant, NEW_YORK)).toBe(localNoon);
	});

	it("names the local calendar date of an instant", () => {
		// 2025-12-31 20:00 UTC is already 2026-01-01 in Kuala Lumpur.
		expect(localDateInTimeZone(NEW_YEAR_UTC - 4 * HOUR_MS, KUALA_LUMPUR)).toBe("2026-01-01");
		expect(localDateInTimeZone(NEW_YEAR_UTC - 4 * HOUR_MS, "UTC")).toBe("2025-12-31");
	});

	it("gives a zone-less Date whose UTC fields show the local date and time", () => {
		const local = wallClockDateInTimeZone(NEW_YEAR_UTC, KUALA_LUMPUR);

		expect([local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate(), local.getUTCHours()]).toStrictEqual([2026, 0, 1, KUALA_LUMPUR_OFFSET_HOURS]);
	});
});
