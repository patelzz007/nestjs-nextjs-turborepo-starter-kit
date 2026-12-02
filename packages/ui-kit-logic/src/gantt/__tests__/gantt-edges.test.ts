// @vitest-environment node
// Gantt edges no other test reaches: the guards against a scale or frequency the types rule out (state restored
// without parsing), a dragged bar wider than the gap it is dropped in, and the recurrence engine's corners.
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { clampToNeighbours, movedEnd } from "../gantt-gesture-math";
import { GANTT_LABELS_EN, makeDefaultGanttFunctions } from "../gantt-i18n";
import { getGanttDateRange, stepGanttDate } from "../gantt-lib";
import { expandRecurrence, GanttRecurrenceError, parseRRuleString } from "../gantt-recurrence";
import { DEFAULT_SCHEDULE_MODE, resolveScheduleMode } from "../gantt-schedule-mode";
import type { GanttEvent, GanttRecurrenceRule, GanttScale } from "../gantt-types";

const UTC = "UTC";
const MONDAY = new Date(Date.UTC(2026, 2, 16));
const NEXT_MONDAY = new Date(Date.UTC(2026, 2, 23));
const EN_CONFIG = { labels: GANTT_LABELS_EN, formats: GANTT_LABELS_EN.formats };

function at(day: number, hour = 0): Date {
	return new Date(Date.UTC(2026, 2, day, hour));
}

describe("a scale or frequency the types rule out", () => {
	const unknownScale = z.custom<GanttScale>(() => true).parse("decade");

	it("is refused by the range, the stepper and the title", () => {
		expect(() => getGanttDateRange(unknownScale, MONDAY, { timeZone: UTC, weekStartsOn: 1 })).toThrow("Unhandled gantt scale");
		expect(() => stepGanttDate(unknownScale, MONDAY, 1, { timeZone: UTC })).toThrow("Unhandled gantt scale");
		const { formatTitle } = makeDefaultGanttFunctions(EN_CONFIG);
		expect(() => formatTitle(unknownScale, { date: MONDAY, activeRange: { start: MONDAY, end: NEXT_MONDAY }, visibleRange: { start: MONDAY, end: NEXT_MONDAY } })).toThrow(
			"Unhandled gantt scale",
		);
	});

	it("is refused by the recurrence engine", () => {
		const rule = z.custom<GanttRecurrenceRule>(() => true).parse({ freq: "hourly", count: 3 });
		const event: GanttEvent = { id: "h", title: "Hourly", start: at(16, 9), end: at(16, 10), recurrence: rule };
		expect(() => expandRecurrence(event, { start: MONDAY, end: NEXT_MONDAY }, { timeZone: UTC })).toThrow(GanttRecurrenceError);
	});
});

describe("gesture edges", () => {
	it("keeps a bar wider than the gap against the earlier neighbour", () => {
		const proposal = { start: new Date(50), end: new Date(400) };
		const current = { start: new Date(120), end: new Date(150) };
		expect(
			clampToNeighbours("move", proposal, current, [
				{ start: 0, end: 100 },
				{ start: 200, end: 300 },
			]),
		).toEqual({ start: new Date(100), end: new Date(450) });
	});

	it("keeps a timed bar that starts at midnight its exact length", () => {
		const moved = movedEnd({ start: at(16), end: at(16, 9), allDay: false }, at(17), 60 * 24, UTC);
		expect(moved.toISOString()).toBe(at(17, 9).toISOString());
	});

	it("words an inverted range as its start alone, never an end before it", () => {
		const { formatEventTime } = makeDefaultGanttFunctions(EN_CONFIG);
		const [from, to] = formatEventTime(at(17, 9), at(16, 9), false).split(GANTT_LABELS_EN.rangeSeparator);
		expect(to).toBe(from);
	});
});

describe("recurrence edges", () => {
	it("refuses an UNTIL it cannot place in the given zone", () => {
		expect(() => parseRRuleString("FREQ=DAILY;UNTIL=20260401T000000", "Not/AZone")).toThrow(GanttRecurrenceError);
	});

	it("stops a weekly rule mid-week at its count, and skips an extra date outside the range", () => {
		const event: GanttEvent = {
			id: "w",
			title: "Weekly",
			start: at(16, 9),
			end: at(16, 10),
			recurrence: { freq: "weekly", byWeekday: ["MO", "WE", "FR"], count: 2, rDates: [new Date(Date.UTC(2026, 5, 1, 9))] },
		};
		const starts = expandRecurrence(event, { start: MONDAY, end: NEXT_MONDAY }, { timeZone: UTC }).map((occurrence) => occurrence.start.toISOString());
		expect(starts).toEqual([at(16, 9).toISOString(), at(18, 9).toISOString()]);
	});
});

describe("resolveScheduleMode", () => {
	it("falls back to the default when neither the row nor the chart chooses", () => {
		expect(resolveScheduleMode(null, undefined)).toBe(DEFAULT_SCHEDULE_MODE);
	});
});
