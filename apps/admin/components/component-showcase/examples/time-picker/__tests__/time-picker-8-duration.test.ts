// The meeting time range's duration label and minute arithmetic: minutes alone under an hour, whole hours, hours
// and minutes, and an unreadable time counted as midnight.
import { describe, expect, it } from "vitest";

import { formatDuration, shiftedEnd, toMinutes } from "../time-picker-8";

describe("time-picker-8 duration helpers", () => {
	it("says minutes alone under an hour, whole hours, and hours with minutes", () => {
		expect(formatDuration(45)).toBe("45 min");
		expect(formatDuration(120)).toBe("2 h");
		expect(formatDuration(90)).toBe("1 h 30 min");
	});

	it("moves the end with the start, only clears it past a start set after a Clear, and stops at the last slot", () => {
		expect(shiftedEnd("09:00", "10:00", "10:30")).toBe("11:30");
		expect(shiftedEnd(null, "10:00", "10:30")).toBe("10:30");
		expect(shiftedEnd(null, "11:00", "10:30")).toBe("11:15");
		expect(shiftedEnd("09:00", "23:30", "10:00")).toBe("23:45");
	});

	it("counts minutes since midnight, and an unreadable time as midnight", () => {
		expect(toMinutes("09:30")).toBe(570);
		expect(toMinutes("not a time")).toBe(0);
	});
});
