// ============================================
// contracts/wall-clock.ts — what a clock on the wall in a time zone reads at an instant, and back
// ============================================
// Pure `Intl`-based conversions (no time-zone database of our own), browser-safe. The trick used throughout: a
// wall-clock reading is encoded as if it were UTC (`Date.UTC(year, month, …)`), so ordinary date arithmetic works on
// local calendar fields.
//
// Design: pure functions over one memoised `Intl.DateTimeFormat` per zone (formatters are expensive to build).

/** Two refinement rounds resolve a local wall-clock time to an instant across one DST transition. */
const OFFSET_REFINEMENT_ROUNDS = 2;
/** Characters of an ISO 8601 calendar date (`YYYY-MM-DD`) at the start of `Date#toISOString()`. */
const ISO_DATE_LENGTH = 10;

const formatters = new Map<string, Intl.DateTimeFormat>();

/**
 * The numeric, 24-hour formatter of one zone, built once.
 *
 * **Design:** memoised (Flyweight).
 */
function formatterFor(timeZone: string): Intl.DateTimeFormat {
	let formatter = formatters.get(timeZone);
	if (formatter === undefined) {
		formatter = new Intl.DateTimeFormat("en-US", {
			timeZone,
			hourCycle: "h23",
			year: "numeric",
			month: "numeric",
			day: "numeric",
			hour: "numeric",
			minute: "numeric",
			second: "numeric",
		});
		formatters.set(timeZone, formatter);
	}
	return formatter;
}

/**
 * The wall-clock reading of `epochMs` in `timeZone`, encoded as if it were UTC (milliseconds dropped).
 *
 * **How to use:** `new Date(wallClockAsUtcMs(now, "Asia/Kuala_Lumpur")).getUTCHours()` is the local hour.
 * **Where to use:** calendar arithmetic in a zone (bucket starts, local dates).
 * **Design:** pure function.
 */
export function wallClockAsUtcMs(epochMs: number, timeZone: string): number {
	const parts = new Map(
		formatterFor(timeZone)
			.formatToParts(new Date(epochMs))
			.map((part) => [part.type, Number(part.value)]),
	);
	// The formatter always writes every one of these parts.
	const read = (type: Intl.DateTimeFormatPartTypes): number => Number(parts.get(type));
	return Date.UTC(read("year"), read("month") - 1, read("day"), read("hour"), read("minute"), read("second"));
}

/**
 * The instant whose wall-clock reading in `timeZone` is `wallClockMs` (encoded as UTC).
 *
 * **How to use:** `instantOfWallClock(Date.UTC(2026, 0, 1), "Asia/Kuala_Lumpur")` is local midnight of 1 January.
 * **Where to use:** turning a local calendar boundary back into an instant.
 * **Design:** fixed-point refinement (two rounds cover one DST change).
 */
export function instantOfWallClock(wallClockMs: number, timeZone: string): number {
	let instant = wallClockMs;
	for (let round = 0; round < OFFSET_REFINEMENT_ROUNDS; round += 1) {
		instant = wallClockMs - (wallClockAsUtcMs(instant, timeZone) - instant);
	}
	return instant;
}

/**
 * The calendar date (`YYYY-MM-DD`) `epochMs` falls on in `timeZone` — e.g. a report's first and last day.
 *
 * **How to use:** `localDateInTimeZone(range.from, range.timeZone)`.
 * **Where to use:** anything that prints a date a person reads in their own zone.
 * **Design:** pure function.
 */
export function localDateInTimeZone(epochMs: number, timeZone: string): string {
	return new Date(wallClockAsUtcMs(epochMs, timeZone)).toISOString().slice(0, ISO_DATE_LENGTH);
}

/**
 * The wall-clock reading of `epochMs` in `timeZone` as a `Date` whose UTC fields carry the local date and time — what
 * a spreadsheet cell (which has no time zone) must hold so it DISPLAYS the local date.
 *
 * **How to use:** `{ type: Date, value: wallClockDateInTimeZone(cell.epochMs, timeZone) }`.
 * **Where to use:** spreadsheet and other zone-less date outputs.
 * **Design:** pure function.
 */
export function wallClockDateInTimeZone(epochMs: number, timeZone: string): Date {
	return new Date(wallClockAsUtcMs(epochMs, timeZone));
}
