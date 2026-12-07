// The time picker's copy and formatters (plan F-09: split from components/time-picker.tsx).
//
// **Design:** Single Responsibility — the copy contract and its default formatters only; no React. Open/Closed — a
// caller overrides one label or one formatter through `TimePickerI18nOverrides` without the picker changing.

import {
	padSegment,
	periodOf,
	toTwelveHour,
	type TimePickerGranularity,
	type TimePickerHourCycle,
	type TimePickerPeriodPosition,
	type TimePickerTime,
	type TimePickerUnit,
} from "@workspace/ui/lib/time-picker/time-values";

/** The time picker's copy — the `timePicker` UI kit label family. */
export interface TimePickerLabels {
	/** Trigger text while there is no value. */
	readonly placeholder: string;
	/** Column headers, which also name the listboxes. */
	readonly hour: string;
	readonly minute: string;
	readonly second: string;
	readonly period: string;
	readonly am: string;
	readonly pm: string;
	readonly now: string;
	readonly clear: string;
	readonly confirm: string;
	/** Names the popup and an inline panel. */
	readonly panelLabel: string;
	/** The clock button in `TimePickerInput`. */
	readonly openPicker: string;
}

export interface TimePickerFormatContext {
	readonly hourCycle: TimePickerHourCycle;
	readonly granularity: TimePickerGranularity;
	readonly periodPosition: TimePickerPeriodPosition;
	readonly labels: TimePickerLabels;
	/** The merged `formatSegment`, so an override reaches `formatValue` too. */
	readonly formatSegment: TimePickerFunctions["formatSegment"];
}

export interface TimePickerFunctions {
	/** Option text in the columns. In 12-hour time the hour arrives as 1 to 12. */
	readonly formatSegment: (value: number, unit: TimePickerUnit) => string;
	/** The value as the trigger and the input show it. */
	readonly formatValue: (time: TimePickerTime, context: TimePickerFormatContext) => string;
}

export interface TimePickerI18nConfig {
	readonly labels: TimePickerLabels;
	readonly functions: TimePickerFunctions;
}

/** One level deeper than `Partial`, so a single label or function can be overridden. */
export interface TimePickerI18nOverrides {
	readonly labels?: Partial<TimePickerLabels> | undefined;
	readonly functions?: Partial<TimePickerFunctions> | undefined;
}

function formatSegmentDefault(value: number): string {
	return padSegment(value);
}

function formatValueDefault(time: TimePickerTime, context: TimePickerFormatContext): string {
	const { hourCycle, granularity, periodPosition, labels, formatSegment } = context;
	const hour = hourCycle === 12 ? toTwelveHour(time.hour) : time.hour;
	const clock = `${formatSegment(hour, "hour")}:${formatSegment(time.minute, "minute")}`;
	const text = granularity === "second" ? `${clock}:${formatSegment(time.second, "second")}` : clock;
	if (hourCycle === 24) {
		return text;
	}
	const period = labels[periodOf(time.hour)];
	return periodPosition === "start" ? `${period} ${text}` : `${text} ${period}`;
}

/**
 * The default segment and value formatters (labels come from `UiKitLabelsProvider`).
 *
 * **How to use:** spread it and replace one function: `{ ...DEFAULT_TIME_PICKER_FUNCTIONS, formatSegment }`.
 * **Where to use:** the base a `TimePicker`'s `i18n.functions` override merges onto.
 */
export const DEFAULT_TIME_PICKER_FUNCTIONS: TimePickerFunctions = {
	formatSegment: formatSegmentDefault,
	formatValue: formatValueDefault,
};

/**
 * Merges per section, so an override can carry one key without restating the rest.
 *
 * **How to use:** `mergeTimePickerI18n({ labels, functions: DEFAULT_TIME_PICKER_FUNCTIONS }, props.i18n)`.
 * **Where to use:** resolving a picker's copy; returns `base` itself when there is nothing to merge.
 * **Design:** a pure function (no React), so it is testable alone.
 */
export function mergeTimePickerI18n(base: TimePickerI18nConfig, overrides?: TimePickerI18nOverrides): TimePickerI18nConfig {
	if (overrides?.labels === undefined && overrides?.functions === undefined) {
		return base;
	}
	return {
		labels: { ...base.labels, ...overrides.labels },
		functions: { ...base.functions, ...overrides.functions },
	};
}
