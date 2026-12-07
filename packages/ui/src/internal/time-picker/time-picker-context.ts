// The time picker's shared state, read by every part (plan F-09: split from components/time-picker.tsx).
//
// **Design:** the parts depend on this context contract, not on the root component (Dependency Inversion), so each
// part lives in its own file and a custom part can be composed in. `useTimePicker` is the public, narrower view of it
// (Interface Segregation: callers get value and actions, not the registry plumbing).

import type { FieldState } from "@workspace/ui/lib/form/field-state";
import { floorIndex, walkEnabled, type TimeGrid } from "@workspace/ui/lib/time-picker/time-grid";
import {
	formatTimeValue,
	parseTimeValue,
	SECONDS_PER_HOUR,
	SECONDS_PER_MINUTE,
	type TimePickerGranularity,
	type TimePickerHourCycle,
	type TimePickerPeriodPosition,
	type TimePickerTime,
} from "@workspace/ui/lib/time-picker/time-values";
import * as React from "react";

import type { TimePickerI18nConfig } from "./time-picker-i18n";

/** What a column pick aimed at, and the time it produced. */
export interface ColumnGoal {
	readonly goal: TimePickerTime;
	readonly result: TimePickerTime;
}

/** The parts of the context the root's value state owns. */
export interface TimePickerValueFields {
	/** The committed value. */
	readonly time: TimePickerTime | null;
	/** What the columns show: a pending draft under `requireConfirm`, else the value. */
	readonly display: TimePickerTime | null;
	readonly open: boolean;
	readonly setOpen: (open: boolean) => void;
	/** Commits, or writes the draft under `requireConfirm`. */
	readonly select: (time: TimePickerTime | null) => void;
	/** Commits and bypasses the draft. */
	readonly commit: (time: TimePickerTime | null) => void;
	readonly confirm: () => void;
	readonly hasDraft: boolean;
	readonly discardDraft: () => void;
}

/** The parts of the context the root's registry owns: nodes and the last column goal. */
export interface TimePickerRegistryFields {
	/** What a column pick aimed at, kept while the value is the time it produced. */
	readonly getGoal: () => ColumnGoal | null;
	readonly setGoal: (goal: ColumnGoal) => void;
	/** The trigger or the input: where a failed `required` check sends focus, and where the root's ref lands. */
	readonly registerFocusTarget: (node: HTMLElement | null) => void;
	readonly registerColumns: (node: HTMLElement | null) => void;
	readonly getColumns: () => HTMLElement | null;
}

export interface TimePickerContextValue extends TimePickerValueFields, TimePickerRegistryFields {
	readonly id: string;
	readonly grid: TimeGrid;
	readonly firstEnabled: TimePickerTime | null;
	readonly hourCycle: TimePickerHourCycle;
	readonly granularity: TimePickerGranularity;
	readonly periodPosition: TimePickerPeriodPosition;
	readonly i18n: TimePickerI18nConfig;
	/** `disabled` or `loading`: nothing can be picked or opened. */
	readonly disabled: boolean;
	readonly loading: boolean;
	readonly readOnly: boolean;
	readonly invalid: boolean;
	readonly state: FieldState;
	readonly requireConfirm: boolean;
	readonly required: boolean;
	readonly fade: boolean;
	readonly label: string | undefined;
	readonly labelledBy: string | undefined;
	readonly describedBy: string | undefined;
	readonly format: (time: TimePickerTime) => string;
}

export const TimePickerContext = React.createContext<TimePickerContextValue | null>(null);

export type TimePickerSurface = "inline" | "popup";

/** "inline" unless a part renders inside `TimePickerContent`. */
export const SurfaceContext = React.createContext<TimePickerSurface>("inline");

/** The selector of every column list a keyboard can reach. */
export const LIST_SELECTOR = '[data-slot="time-picker-column-list"]:not([aria-disabled="true"])';

/**
 * The picker's context, or an error naming the part used outside a `TimePicker`.
 *
 * **How to use:** `const context = useTimePickerContext("TimePickerColumn");`
 * **Where to use:** every time picker part.
 */
export function useTimePickerContext(part: string): TimePickerContextValue {
	const context = React.useContext(TimePickerContext);
	if (context === null) {
		throw new Error(`${part} must be used within a TimePicker`);
	}
	return context;
}

export interface TimePickerApi {
	/** The committed value in the value format, or `null`. */
	readonly value: string | null;
	readonly time: TimePickerTime | null;
	readonly open: boolean;
	readonly setOpen: (open: boolean) => void;
	/** Commits a value as given, with no snapping and no draft. */
	readonly setValue: (value: string | null) => void;
	/** Same as `TimePickerNow`. */
	readonly now: () => void;
	/** Same as `TimePickerClear`. */
	readonly clear: () => void;
	/** Commits a pending draft and closes the popover. */
	readonly confirm: () => void;
}

/**
 * Selects the current time, floored to the steps, then looking forward before back (14:38 on a 15 minute step is
 * 14:30). The only clock read, inside an action: reading it while rendering would differ between server and client.
 *
 * **Where to use:** `TimePickerNow` and `useTimePicker().now`.
 */
export function pickNow(context: TimePickerContextValue): void {
	const now = new Date();
	const { grid } = context;
	const minutes = context.granularity === "hour" ? 0 : now.getMinutes() * SECONDS_PER_MINUTE;
	const seconds = context.granularity === "second" ? now.getSeconds() : 0;
	const index = floorIndex(grid, now.getHours() * SECONDS_PER_HOUR + minutes + seconds);
	const time = walkEnabled(grid, index, 1, false) ?? walkEnabled(grid, index - 1, -1, false);
	if (time !== null) {
		context.select(time);
	}
}

/**
 * The picker's state and actions, inside a `TimePicker`.
 *
 * **How to use:** `const { value, setValue, now } = useTimePicker();` in a part rendered inside the picker.
 * **Where to use:** custom footers and actions.
 * **Design:** a narrow façade over the context (Interface Segregation).
 */
export function useTimePicker(): TimePickerApi {
	const context = useTimePickerContext("useTimePicker");
	return {
		value: context.time === null ? null : formatTimeValue(context.time, context.granularity),
		time: context.time,
		open: context.open,
		setOpen: context.setOpen,
		setValue: (value: string | null): void => {
			context.commit(parseTimeValue(value));
		},
		now: (): void => {
			pickNow(context);
		},
		clear: (): void => {
			context.select(null);
		},
		confirm: context.confirm,
	};
}
