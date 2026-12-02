// ============================================
// notifications/domain/policies/quiet-hours.ts — when held notifications may go (ADR 070)
// ============================================
// Computed in the person's IANA time zone at the moment of sending, never stored as a UTC offset, so a
// daylight-saving change moves the window with the clock.

import { MINUTES_PER_DAY } from "@workspace/shared";

const MS_PER_MINUTE = 60_000;
const MINUTES_PER_HOUR = 60;
const DAYS_PER_WEEK = 7;
/** The digest goes out at 08:00 local time. */
export const DIGEST_LOCAL_HOUR = 8;
/** Weekly digests go out on Mondays (ISO weekday 1). */
const MONDAY = 1;

export interface QuietHours {
	readonly enabled: boolean;
	readonly startMinute: number;
	readonly endMinute: number;
	readonly timeZone: string;
}

/** Minute of the local day and ISO weekday (1 = Monday … 7 = Sunday) at `epochMs` in `timeZone`. */
export function localClock(epochMs: number, timeZone: string): { readonly minuteOfDay: number; readonly isoWeekday: number } {
	// One field per formatter: each formats to exactly that field, so nothing has to be picked out of the parts.
	const field = (options: Intl.DateTimeFormatOptions): string => new Intl.DateTimeFormat("en-GB", { timeZone, ...options }).format(epochMs);
	const weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
	return {
		minuteOfDay: Number(field({ hour: "2-digit", hourCycle: "h23" })) * MINUTES_PER_HOUR + Number(field({ minute: "2-digit" })),
		isoWeekday: weekdays.indexOf(field({ weekday: "short" })) + 1,
	};
}

/** Whether `minute` falls in a window that may wrap past midnight (22:00–07:00). */
export function isInWindow(minute: number, startMinute: number, endMinute: number): boolean {
	if (startMinute === endMinute) {
		return false;
	}
	return startMinute < endMinute ? minute >= startMinute && minute < endMinute : minute >= startMinute || minute < endMinute;
}

/** When a notification held by quiet hours may go: `null` when it may go now. */
export function quietHoursRelease(epochMs: number, quietHours: QuietHours): number | null {
	if (!quietHours.enabled) {
		return null;
	}
	const { minuteOfDay } = localClock(epochMs, quietHours.timeZone);
	if (!isInWindow(minuteOfDay, quietHours.startMinute, quietHours.endMinute)) {
		return null;
	}
	const minutesLeft = (quietHours.endMinute - minuteOfDay + MINUTES_PER_DAY) % MINUTES_PER_DAY;
	// Recomputed at release: a DST change inside the window is absorbed by the next check.
	return epochMs + minutesLeft * MS_PER_MINUTE;
}

/** The next digest moment after `epochMs`: 08:00 local, daily or on Mondays. */
export function nextDigestAt(epochMs: number, timeZone: string, frequency: "DAILY" | "WEEKLY"): number {
	const { minuteOfDay, isoWeekday } = localClock(epochMs, timeZone);
	const target = DIGEST_LOCAL_HOUR * MINUTES_PER_HOUR;
	let days = minuteOfDay < target ? 0 : 1;
	if (frequency === "WEEKLY") {
		const weekday = ((isoWeekday - 1 + days) % DAYS_PER_WEEK) + 1;
		days += (MONDAY - weekday + DAYS_PER_WEEK) % DAYS_PER_WEEK;
	}
	const roughly = epochMs + (days * MINUTES_PER_DAY + target - minuteOfDay) * MS_PER_MINUTE;
	// Re-anchor on the local clock at the target: a DST shift in between (one hour, or Troll's two) moves it by the shift.
	const drift = localClock(roughly, timeZone).minuteOfDay - target;
	return roughly - drift * MS_PER_MINUTE;
}
