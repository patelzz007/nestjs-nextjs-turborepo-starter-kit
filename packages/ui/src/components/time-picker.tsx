"use client";

// Time picker: scrollable hour, minute, second and AM/PM columns, a typable
// input, steps, bounds and localized labels. Ported from reui's time picker;
// its copy comes from the `timePicker` UI kit label family.
//
// This is the public module (`@workspace/ui/components/time-picker`). Plan F-09 split the 1,648-line file by concern
// into `src/internal/time-picker/`: copy (`time-picker-i18n`), variants, the context contract, the root and its state
// hooks, the triggers and input (with pure text parsing), the surfaces, the column (pure model + hooks + view) and the
// footer. Every export below is unchanged, so no consumer moves.
//
// **Design:** a façade module (one stable import for consumers) over single-responsibility parts.

export { formatTimeValue, parseTimeInput, parseTimeValue } from "@workspace/ui/lib/time-picker/time-values";
export type { ParseTimeInputOptions } from "@workspace/ui/lib/time-picker/time-values";
export type {
	TimePickerColumnType,
	TimePickerGranularity,
	TimePickerHourCycle,
	TimePickerPeriod,
	TimePickerPeriodPosition,
	TimePickerTime,
	TimePickerUnit,
} from "@workspace/ui/lib/time-picker/time-values";
export type { TimePickerTimeDisabled } from "@workspace/ui/lib/time-picker/time-grid";

export {
	DEFAULT_TIME_PICKER_FUNCTIONS,
	mergeTimePickerI18n,
	type TimePickerFormatContext,
	type TimePickerFunctions,
	type TimePickerI18nConfig,
	type TimePickerI18nOverrides,
	type TimePickerLabels,
} from "../internal/time-picker/time-picker-i18n";
export { timePickerInputVariants, timePickerPanelVariants, timePickerTriggerVariants } from "../internal/time-picker/time-picker-variants";
export { useTimePicker, type TimePickerApi } from "../internal/time-picker/time-picker-context";
export { TimePicker, type TimePickerProps } from "../internal/time-picker/time-picker-root";
export {
	TimePickerInput,
	TimePickerTrigger,
	TimePickerValue,
	type TimePickerInputProps,
	type TimePickerTriggerProps,
	type TimePickerValueProps,
} from "../internal/time-picker/time-picker-triggers";
export {
	TimePickerColumns,
	TimePickerContent,
	TimePickerPanel,
	type TimePickerColumnsProps,
	type TimePickerContentProps,
	type TimePickerPanelProps,
} from "../internal/time-picker/time-picker-surfaces";
export { TimePickerColumn, type TimePickerColumnProps } from "../internal/time-picker/time-picker-column";
export {
	TimePickerClear,
	TimePickerConfirm,
	TimePickerFooter,
	TimePickerNow,
	type TimePickerActionProps,
	type TimePickerFooterProps,
} from "../internal/time-picker/time-picker-footer";
