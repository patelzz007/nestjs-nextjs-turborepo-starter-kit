// Reading and stepping typed time text in `TimePickerInput` (plan F-09: split from components/time-picker.tsx).
//
// **Design:** pure functions over the context's settings (Single Responsibility: text ↔ time only), so the input
// component keeps only its event wiring.

import { lastEnabledTime, nearestEnabled, spanInWindow, stepEnabled, type TimeStepDirection } from "@workspace/ui/lib/time-picker/time-grid";
import {
	parseTimeInput,
	periodOf,
	sameTime,
	toSeconds,
	type TimePickerGranularity,
	type TimePickerPeriod,
	type TimePickerTime,
} from "@workspace/ui/lib/time-picker/time-values";

import type { TimePickerContextValue } from "./time-picker-context";

/** The placeholder mask for the picker's hour cycle, period position and granularity. */
export function inputMask(context: TimePickerContextValue): string {
	if (context.hourCycle === 12) {
		return context.periodPosition === "start" ? "-- --:--" : "--:-- --";
	}
	return context.granularity === "second" ? "--:--:--" : "--:--";
}

/** The period a 12-hour time typed without one takes: the one on screen, else the first selectable one. */
function typedPeriodFallback(context: TimePickerContextValue): TimePickerPeriod {
	if (context.time !== null) {
		return periodOf(context.time.hour);
	}
	return context.firstEnabled === null ? "am" : periodOf(context.firstEnabled.hour);
}

/** Reads typed text into a time, preferring the half of the day the bounds allow. */
export function parseTyped(context: TimePickerContextValue, source: string): TimePickerTime | null {
	const { labels } = context.i18n;
	if (context.hourCycle === 24) {
		return parseTimeInput(source, { labels });
	}
	/* No period typed: prefer the one on screen, but not over a time that
	   only the other half of the day allows (2:30 with a morning minimum). */
	const period = typedPeriodFallback(context);
	const here = parseTimeInput(source, { hourCycle: 12, labels, period });
	const there = parseTimeInput(source, { hourCycle: 12, labels, period: period === "am" ? "pm" : "am" });
	if (here === null || there === null || sameTime(here, there)) {
		return here;
	}
	const inBounds = (typed: TimePickerTime): boolean => spanInWindow(context.grid, toSeconds(typed), toSeconds(typed));
	if (inBounds(here)) {
		return here;
	}
	return inBounds(there) ? there : here;
}

/** Drops the units finer than the granularity. */
function truncateToGranularity(time: TimePickerTime, granularity: TimePickerGranularity): TimePickerTime {
	return {
		hour: time.hour,
		minute: granularity === "hour" ? 0 : time.minute,
		second: granularity === "second" ? time.second : 0,
	};
}

/** What reading the typed text does: clear the value, commit a time, or nothing. */
export type TypedRead = { readonly kind: "clear" } | { readonly kind: "commit"; readonly time: TimePickerTime } | { readonly kind: "none" };

/**
 * What committing typed text does. Empty text clears; unchanged text is no edit (a custom `formatValue` may not parse
 * back); otherwise the parsed time snaps to the steps and bounds (an enabled time on the grid is its own nearest).
 */
export function readTyped(context: TimePickerContextValue, text: string, formatted: string): TypedRead {
	if (text.trim() === "") {
		return { kind: "clear" };
	}
	if (text === formatted) {
		return { kind: "none" };
	}
	const typed = parseTyped(context, text);
	const next = typed === null ? null : nearestEnabled(context.grid, truncateToGranularity(typed, context.granularity));
	return next === null ? { kind: "none" } : { kind: "commit", time: next };
}

/** The time ArrowUp / ArrowDown moves to: from the typed or committed time, else the first or last selectable one. */
export function steppedTime(context: TimePickerContextValue, text: string | null, direction: TimeStepDirection): TimePickerTime | null {
	const typed = text === null ? null : parseTyped(context, text);
	const from = typed ?? context.time;
	if (from !== null) {
		return stepEnabled(context.grid, from, direction);
	}
	return direction === 1 ? context.firstEnabled : lastEnabledTime(context.grid);
}
