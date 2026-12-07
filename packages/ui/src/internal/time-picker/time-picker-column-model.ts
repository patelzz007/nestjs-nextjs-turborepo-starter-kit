// A time picker column's pure model: its options, which row the keyboard sits on, where each key moves, and the
// typeahead (plan F-09: split from the 270-line `TimePickerColumn` component).
//
// **Design:** Single Responsibility — pure functions over the column's options and the time grid, no React and no
// DOM (except `syncOverflow`, which only toggles two attributes), so the keyboard rules are testable without
// rendering. The column component and its hook own state and effects.

import { isNumberPrimitive } from "@workspace/shared";
import { hasEnabled, type TimeGrid } from "@workspace/ui/lib/time-picker/time-grid";
import {
	normalizeTyped,
	padSegment,
	periodOf,
	toTwelveHour,
	type TimePickerColumnType,
	type TimePickerGranularity,
	type TimePickerHourCycle,
	type TimePickerPeriod,
	type TimePickerTime,
} from "@workspace/ui/lib/time-picker/time-values";

import type { TimePickerI18nConfig } from "./time-picker-i18n";

/* Row height and list padding follow the kit Select item and group, as custom
   properties so a list is exactly N rows tall; the 4px list padding keeps the
   focus ring from clipping. */
export const COLUMN_CLASS =
	"group/time-picker-column flex min-w-16 flex-1 flex-col [--time-picker-option-height:calc(var(--spacing)*8)] [--time-picker-list-padding:calc(var(--spacing)*1)]";

/* The Select label, centered, with a little more room on top so the header
   clears the surface edge. It gains contrast while its list has keyboard
   focus, which says which column the arrows move. */
export const LABEL_CLASS =
	"px-2 pt-2.5 pb-1.5 text-center text-xs whitespace-nowrap text-muted-foreground transition-colors select-none group-has-focus-visible/time-picker-column:text-foreground";

/* Five rows unless an ancestor sets `--time-picker-rows`; keep it odd so the
   selection can sit in the middle. The fade masks only an end with rows
   scrolled past it, so the first and last rows are never dimmed at rest;
   `--time-picker-fade-size` sets its depth. The mask's opaque stop is a mask
   value, not a colour. */
export const LIST_CLASS =
	"group/time-picker-list relative flex h-[calc(var(--time-picker-option-height)*var(--time-picker-rows,5)+var(--spacing)*(var(--time-picker-rows,5)-1)+var(--time-picker-list-padding)*2)] flex-col gap-1 overflow-y-auto overscroll-contain px-2 py-(--time-picker-list-padding) outline-none [scrollbar-width:none] data-empty:focus-visible:outline-2 data-empty:focus-visible:-outline-offset-2 data-empty:focus-visible:outline-ring data-empty:focus-visible:outline-solid data-fade:[mask-image:linear-gradient(to_bottom,transparent,black_var(--time-picker-fade-start,0px),black_calc(100%-var(--time-picker-fade-end,0px)),transparent)] data-overflow-end:[--time-picker-fade-end:var(--time-picker-fade-size,var(--time-picker-option-height))] data-overflow-start:[--time-picker-fade-start:var(--time-picker-fade-size,var(--time-picker-option-height))] [&::-webkit-scrollbar]:hidden";

/* Radius and type follow the Select item; the keyboard ring follows the
   Button's focus ring. The filled pill for the value is this primitive's own:
   a select marks its choice with a check. */
export const OPTION_CLASS =
	"flex h-(--time-picker-option-height) shrink-0 cursor-default items-center justify-center rounded-sm text-sm tabular-nums ring-ring/50 transition-[color,background-color,box-shadow] duration-100 select-none not-aria-selected:hover:bg-accent not-aria-selected:hover:text-accent-foreground aria-disabled:pointer-events-none aria-disabled:opacity-50 aria-selected:bg-primary aria-selected:font-medium aria-selected:text-primary-foreground group-focus-visible/time-picker-list:data-highlighted:ring-3 forced-colors:aria-selected:bg-[Highlight] forced-colors:aria-selected:text-[HighlightText] forced-colors:group-focus-visible/time-picker-list:data-highlighted:outline-2 forced-colors:group-focus-visible/time-picker-list:data-highlighted:outline-solid";

/** Scroll slack (px) below which a list end counts as reached. */
const OVERFLOW_TOLERANCE_PX = 1;
/** Rows PageUp / PageDown move. */
const PAGE_ROWS = 5;
/** Two digits typed within this window read as one number: 1 then 4 is 14. */
const TYPEAHEAD_WINDOW_MS = 1000;
/** Half a row: the arrows' starting point for a value between two rows. */
const HALF_ROW = 0.5;
const DIGIT_PATTERN = /\d/u;
const PERIODS: readonly [TimePickerPeriod, TimePickerPeriod] = ["am", "pm"];
/** The selector of a column's option row. */
export const OPTION_ROW_SELECTOR = "[data-option-index]";
/** The time a column pick starts from when there is no value. */
export const MIDNIGHT: TimePickerTime = { hour: 0, minute: 0, second: 0 };

export type TimePickerOptionValue = number | TimePickerPeriod;

export interface TimePickerOption {
	readonly value: TimePickerOptionValue;
	readonly label: string;
	/** The number typed to reach it: 12-hour labels, not 24-hour values. */
	readonly typed: number | null;
	readonly disabled: boolean;
}

/** The digits typed so far and when, for two-digit typeahead. */
export interface TypeaheadBuffer {
	readonly text: string;
	readonly at: number;
}

/**
 * Marks which ends of a list have rows scrolled out of view, for the fade. Written to the DOM directly: it changes
 * every scroll frame and nothing renders from it.
 */
export function syncOverflow(list: HTMLElement): void {
	list.toggleAttribute("data-overflow-start", list.scrollTop > OVERFLOW_TOLERANCE_PX);
	list.toggleAttribute("data-overflow-end", list.scrollTop + list.clientHeight < list.scrollHeight - OVERFLOW_TOLERANCE_PX);
}

/** The column's value in `time`: the unit, or the period. */
export function columnValueOf(time: TimePickerTime, type: TimePickerColumnType): TimePickerOptionValue {
	return type === "period" ? periodOf(time.hour) : time[type];
}

/**
 * Which of the column's values any selectable time keeps (the expensive part; labels are recomputed freely).
 *
 * **Where to use:** memoised in the column hook, by type, grid and the displayed hour and minute.
 */
export function columnFlags(type: TimePickerColumnType, grid: TimeGrid, displayHour: number | undefined, displayMinute: number | undefined): boolean[] {
	if (type === "period") {
		return PERIODS.map((period: TimePickerPeriod): boolean => hasEnabled(grid, { period }));
	}
	if (type === "hour") {
		return grid.hours.map((hour: number): boolean => hasEnabled(grid, { hour }));
	}
	const values = type === "minute" ? grid.minutes : grid.seconds;
	return values.map((value: number): boolean =>
		hasEnabled(grid, {
			hour: displayHour,
			minute: type === "second" ? displayMinute : value,
			second: type === "second" ? value : undefined,
		}),
	);
}

/** The column's rows: value, label, what typing reaches it, and whether it is selectable. */
export function columnOptions(
	type: TimePickerColumnType,
	grid: TimeGrid,
	flags: readonly boolean[],
	hourCycle: TimePickerHourCycle,
	period: TimePickerPeriod,
	i18n: TimePickerI18nConfig,
): TimePickerOption[] {
	const { formatSegment } = i18n.functions;
	if (type === "period") {
		return PERIODS.map((value: TimePickerPeriod, index: number): TimePickerOption => ({ value, label: i18n.labels[value], typed: null, disabled: flags[index] !== true }));
	}
	if (type === "hour") {
		return grid.hours.flatMap((hour: number, index: number): TimePickerOption[] => {
			if (hourCycle === 12 && periodOf(hour) !== period) {
				return [];
			}
			const shown = hourCycle === 12 ? toTwelveHour(hour) : hour;
			return [{ value: hour, label: formatSegment(shown, "hour"), typed: shown, disabled: flags[index] !== true }];
		});
	}
	const values = type === "minute" ? grid.minutes : grid.seconds;
	return values.map((value: number, index: number): TimePickerOption => ({ value, label: formatSegment(value, type), typed: value, disabled: flags[index] !== true }));
}

/** The last item passing `test` (`Array.prototype.findLast` is ES2023, newer than this package's `lib`). */
export function findLast<T>(items: readonly T[], test: (item: T) => boolean): T | undefined {
	for (let index = items.length - 1; index >= 0; index -= 1) {
		const item = items[index];
		if (item !== undefined && test(item)) {
			return item;
		}
	}
	return undefined;
}

/**
 * The row the keyboard sits on: the selection; for a value off the steps the enabled row below it; when empty, the
 * first enabled time's row.
 */
export function highlightFor(
	options: readonly TimePickerOption[],
	enabled: readonly number[],
	selectedIndex: number,
	current: TimePickerOptionValue | undefined,
	first: TimePickerOptionValue | undefined,
): number {
	if (selectedIndex !== -1) {
		return selectedIndex;
	}
	if (current !== undefined && isNumberPrimitive(current)) {
		const below = findLast(enabled, (index: number): boolean => {
			const value = options[index]?.value;
			return value !== undefined && isNumberPrimitive(value) && value < current;
		});
		return below ?? enabled.at(0) ?? -1;
	}
	const preferred = enabled.find((index: number): boolean => options[index]?.value === first);
	return preferred ?? enabled.at(0) ?? -1;
}

/** Where the arrows start: the selected row, between rows for a value off the steps, and just short of the highlight when empty. */
export function arrowStart(
	options: readonly TimePickerOption[],
	selectedIndex: number,
	highlightIndex: number,
	current: TimePickerOptionValue | undefined,
	down: boolean,
): number {
	if (selectedIndex !== -1) {
		return selectedIndex;
	}
	if (current !== undefined && isNumberPrimitive(current)) {
		const above = options.findIndex((option: TimePickerOption): boolean => isNumberPrimitive(option.value) && option.value > current);
		return (above === -1 ? options.length : above) - HALF_ROW;
	}
	if (highlightIndex === -1) {
		return -HALF_ROW;
	}
	return highlightIndex + (down ? -HALF_ROW : HALF_ROW);
}

/**
 * The row a navigation key moves to from `position`, `undefined` when there is none, or `null` when the key is not a
 * navigation key. Arrows step, Home / End jump, PageUp / PageDown move five rows (or to the end).
 */
export function navigationTarget(key: string, enabled: readonly number[], position: number): number | undefined | null {
	const first = enabled.at(0);
	const last = enabled.at(-1);
	switch (key) {
		case "ArrowDown":
			return enabled.find((index: number): boolean => index > position);
		case "ArrowUp":
			return findLast(enabled, (index: number): boolean => index < position);
		case "Home":
			return first;
		case "End":
			return last;
		case "PageDown":
			return enabled.find((index: number): boolean => index >= position + PAGE_ROWS) ?? last;
		case "PageUp":
			return findLast(enabled, (index: number): boolean => index <= position - PAGE_ROWS) ?? first;
		default:
			return null;
	}
}

/** The period column's typeahead: `a` / `p` or a label's first letter; the same letter again moves to the next match. */
function periodTypeahead(options: readonly TimePickerOption[], key: string, highlightIndex: number): number {
	const found = options.flatMap((option: TimePickerOption, index: number): number[] =>
		!option.disabled && ((key === "a" && option.value === "am") || (key === "p" && option.value === "pm") || normalizeTyped(option.label).startsWith(key)) ? [index] : [],
	);
	return found[(found.indexOf(highlightIndex) + 1) % found.length] ?? -1;
}

/** A typeahead result: the row to move to (`-1` for none) and the buffer to keep. */
export interface TypeaheadResult {
	readonly index: number;
	readonly buffer: TypeaheadBuffer;
}

/**
 * The row a typed key reaches. Digits typed within a second read as one number (1 then 4 is 14); a number no row
 * has falls back to the last digit alone, then to the first row it starts (3 on a 15 minute step reaches 30).
 */
export function typeaheadTarget(
	type: TimePickerColumnType,
	options: readonly TimePickerOption[],
	key: string,
	timeStamp: number,
	buffer: TypeaheadBuffer,
	highlightIndex: number,
): TypeaheadResult {
	if (type === "period") {
		return { index: periodTypeahead(options, key, highlightIndex), buffer };
	}
	if (!DIGIT_PATTERN.test(key)) {
		return { index: -1, buffer };
	}
	const fresh = timeStamp - buffer.at > TYPEAHEAD_WINDOW_MS;
	let typed = !fresh && buffer.text.length === 1 ? buffer.text + key : key;
	const find = (digits: string): number => options.findIndex((option: TimePickerOption): boolean => !option.disabled && option.typed === Number(digits));
	let index = find(typed);
	if (index === -1 && typed.length > 1) {
		typed = key;
		index = find(typed);
	}
	if (index === -1) {
		index = options.findIndex((option: TimePickerOption): boolean => !option.disabled && option.typed !== null && padSegment(option.typed).startsWith(typed));
	}
	return { index, buffer: { text: typed, at: timeStamp } };
}

/** The period the hour column lists: the shown time's, else the first selectable time's, else AM. */
export function fallbackListPeriod(display: TimePickerTime | null, firstEnabled: TimePickerTime | null): TimePickerPeriod {
	if (display !== null) {
		return periodOf(display.hour);
	}
	return firstEnabled === null ? "am" : periodOf(firstEnabled.hour);
}

/** Whether the hour cycle or the granularity leaves this column out. */
export function isColumnHidden(type: TimePickerColumnType, hourCycle: TimePickerHourCycle, granularity: TimePickerGranularity): boolean {
	return (type === "period" && hourCycle !== 12) || (type === "minute" && granularity === "hour") || (type === "second" && granularity !== "second");
}
