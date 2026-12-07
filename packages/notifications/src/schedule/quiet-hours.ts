// ============================================
// quiet-hours.ts — when held notifications may go, and when the digest goes
// ============================================
// Computed in the person's IANA time zone at the moment of sending, never stored as a UTC offset, so a
// daylight-saving change moves the window with the clock.

const MS_PER_MINUTE = 60_000;
const MINUTES_PER_HOUR = 60;
const HOURS_PER_DAY = 24;
const MINUTES_PER_DAY = MINUTES_PER_HOUR * HOURS_PER_DAY;
const DAYS_PER_WEEK = 7;
/** The digest goes out at 08:00 local time. */
export const DIGEST_LOCAL_HOUR = 8;
/** Weekly digests go out on Mondays (ISO weekday 1). */
const MONDAY = 1;
/** The hour a person's default quiet window starts (22:00 local). */
const DEFAULT_QUIET_START_HOUR = 22;
/** The hour a person's default quiet window ends (07:00 local). */
const DEFAULT_QUIET_END_HOUR = 7;
/** The default quiet window's start, in minutes of the local day (22:00). */
export const DEFAULT_QUIET_START_MINUTE = DEFAULT_QUIET_START_HOUR * MINUTES_PER_HOUR;
/** The default quiet window's end, in minutes of the local day (07:00). */
export const DEFAULT_QUIET_END_MINUTE = DEFAULT_QUIET_END_HOUR * MINUTES_PER_HOUR;
/** Short weekday names as `en-GB` formats them, Monday first (index + 1 = ISO weekday). */
const WEEKDAYS: readonly string[] = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** How often a person's held email is gathered into one digest. */
export type DigestFrequency = "DAILY" | "WEEKLY";

/** A person's quiet window: minutes of the local day, which may wrap past midnight. */
export interface QuietHours {
	readonly enabled: boolean;
	readonly startMinute: number;
	readonly endMinute: number;
	readonly timeZone: string;
}

/** The local minute of the day and ISO weekday (1 = Monday … 7 = Sunday) at a moment. */
export interface LocalClockReading {
	readonly minuteOfDay: number;
	readonly isoWeekday: number;
}

/**
 * One field of the local date at `epochMs` in `timeZone`, formatted on its own.
 *
 * **Design:** one formatter per field, so nothing has to be picked out of a list of parts.
 */
function localField(epochMs: number, timeZone: string, options: Intl.DateTimeFormatOptions): string {
	return new Intl.DateTimeFormat("en-GB", { timeZone, ...options }).format(epochMs);
}

/**
 * Minute of the local day and ISO weekday (1 = Monday … 7 = Sunday) at `epochMs` in `timeZone`.
 *
 * **Design:** pure function over the platform's IANA database (`Intl`), no time-zone library.
 *
 * **How to use:** `const { minuteOfDay, isoWeekday } = localClock(Date.now(), "Asia/Kuala_Lumpur")`.
 *
 * **Where to use:** anywhere a rule is stated in the person's own clock (quiet hours, digests, "send at 9").
 */
export function localClock(epochMs: number, timeZone: string): LocalClockReading {
	const hour = Number(localField(epochMs, timeZone, { hour: "2-digit", hourCycle: "h23" }));
	const minute = Number(localField(epochMs, timeZone, { minute: "2-digit" }));
	return {
		minuteOfDay: hour * MINUTES_PER_HOUR + minute,
		isoWeekday: WEEKDAYS.indexOf(localField(epochMs, timeZone, { weekday: "short" })) + 1,
	};
}

/**
 * Whether `minute` falls in a window that may wrap past midnight (22:00–07:00). An empty window holds nothing.
 *
 * **Design:** pure predicate; the end is exclusive so back-to-back windows never overlap.
 *
 * **How to use:** `isInWindow(localClock(now, zone).minuteOfDay, startMinute, endMinute)`.
 *
 * **Where to use:** quiet hours, and any "only between" rule on the local day.
 */
export function isInWindow(minute: number, startMinute: number, endMinute: number): boolean {
	if (startMinute === endMinute) {
		return false;
	}
	return startMinute < endMinute ? minute >= startMinute && minute < endMinute : minute >= startMinute || minute < endMinute;
}

/**
 * When a notification held by quiet hours may go: `null` when it may go now.
 *
 * **Design:** pure function; the release is recomputed when it comes, so a DST change inside the window is absorbed.
 *
 * **How to use:** `const heldUntil = quietHoursRelease(now, quietHours); status = heldUntil === null ? "QUEUED" : "HELD"`.
 *
 * **Where to use:** in the fan-out, for the channels that interrupt (push, SMS) of a non-urgent notification.
 */
export function quietHoursRelease(epochMs: number, quietHours: QuietHours): number | null {
	if (!quietHours.enabled) {
		return null;
	}
	const { minuteOfDay } = localClock(epochMs, quietHours.timeZone);
	if (!isInWindow(minuteOfDay, quietHours.startMinute, quietHours.endMinute)) {
		return null;
	}
	const minutesLeft = (quietHours.endMinute - minuteOfDay + MINUTES_PER_DAY) % MINUTES_PER_DAY;
	return epochMs + minutesLeft * MS_PER_MINUTE;
}

/**
 * The next digest moment after `epochMs`: 08:00 local, daily or on Mondays.
 *
 * **Design:** pure function; re-anchored on the local clock at the target, so a DST shift in between (one hour, or
 * Troll's two) still lands on 08:00.
 *
 * **How to use:** `heldUntil = nextDigestAt(now, schedule.timeZone, schedule.digestFrequency)`.
 *
 * **Where to use:** when a digestible email is held for the person's digest instead of sent.
 */
export function nextDigestAt(epochMs: number, timeZone: string, frequency: DigestFrequency): number {
	const { minuteOfDay, isoWeekday } = localClock(epochMs, timeZone);
	const target = DIGEST_LOCAL_HOUR * MINUTES_PER_HOUR;
	let days = minuteOfDay < target ? 0 : 1;
	if (frequency === "WEEKLY") {
		const weekday = ((isoWeekday - 1 + days) % DAYS_PER_WEEK) + 1;
		days += (MONDAY - weekday + DAYS_PER_WEEK) % DAYS_PER_WEEK;
	}
	const roughly = epochMs + (days * MINUTES_PER_DAY + target - minuteOfDay) * MS_PER_MINUTE;
	const drift = localClock(roughly, timeZone).minuteOfDay - target;
	return roughly - drift * MS_PER_MINUTE;
}
