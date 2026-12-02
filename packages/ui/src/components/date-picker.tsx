"use client";

import { Calendar } from "@workspace/ui/components/calendar";
import { FloatingLabelFrame } from "@workspace/ui/components/floating-label-frame";
import { Popover, PopoverContent, PopoverTrigger } from "@workspace/ui/components/popover";
import { useUiKitLabels } from "@workspace/ui/components/ui-kit-labels-provider";
import type { UiKitLabelsOverride } from "@workspace/ui/lib/labels/ui-kit-labels";
import { parseOptionalDate, useCalendarBounds } from "@workspace/ui/lib/form/calendar-bounds";
import { formatDateInputString } from "@workspace/ui/lib/form/date-input";
import { resolveFieldState } from "@workspace/ui/lib/form/field-state";
import { floatingLabelRestingHiddenClasses, floatingLabelTriggerClasses, inputVariants } from "@workspace/ui/lib/form/field-variants";
import { cn } from "@workspace/ui/lib/core/utils";
import type { VariantProps } from "class-variance-authority";
import { format } from "date-fns";
import { CalendarIcon } from "lucide-react";
import * as React from "react";

/** date-fns pattern for the trigger label when no `formatDate` is supplied (long localized date, e.g. "April 29th, 2026"). */
const DEFAULT_DISPLAY_FORMAT = "PPP";

function formatDisplayDate(date: Date): string {
	return format(date, DEFAULT_DISPLAY_FORMAT);
}

interface CalendarSelectionProps {
	readonly selected?: Date;
	readonly defaultMonth?: Date;
}

const NO_SELECTION: CalendarSelectionProps = {};

/** The date picker's copy (`datePicker` label family). */
export interface DatePickerLabels {
	/** The open calendar's accessible name, announced when it opens. */
	readonly dialog: string;
}

export interface DatePickerProps extends VariantProps<typeof inputVariants> {
	/** The trigger's id, for a `Label`'s `htmlFor`. */
	readonly id?: string;
	/** Submits the value with a native form under this name. */
	readonly name?: string;
	/** Controlled `yyyy-MM-dd` value. Pair with `onValueChange`. */
	readonly value?: string;
	/** Initial `yyyy-MM-dd` value when uncontrolled. */
	readonly defaultValue?: string;
	/** Shown on the trigger while no date is selected — supplied by the caller (i18n). */
	readonly placeholder?: string;
	/** Disables the trigger. */
	readonly disabled?: boolean;
	/** Shows the trigger as busy and disables it. */
	readonly loading?: boolean;
	/** Classes for the trigger, or for the outlined box when it has a `label`. */
	readonly className?: string;
	/**
	 * A floating label: it rests inside the empty trigger (the placeholder hidden in its place) and rises onto the
	 * outline on focus, while the calendar is open, or once a day is picked. It names the trigger.
	 */
	readonly label?: React.ReactNode;
	/** Styles the trigger as invalid. A button cannot carry `aria-invalid`, so link the error text with `ariaDescribedBy`. */
	readonly ariaInvalid?: boolean | "true" | "false" | "grammar" | "spelling";
	/** Id(s) of the element(s) describing the field — its hint and, when invalid, its error message. */
	readonly ariaDescribedBy?: string;
	/**
	 * Names the trigger when no visible `Label` points at its `id`. A hyphenated
	 * `aria-label` would type-check on this component and be dropped, so the
	 * name is a prop of its own, like `ariaDescribedBy`.
	 */
	readonly ariaLabel?: string;
	/** The first day that can be picked, as `yyyy-MM-dd`. */
	readonly fromDate?: string;
	/** The last day that can be picked, as `yyyy-MM-dd`. */
	readonly toDate?: string;
	/** Formats the selected date for the trigger label (locale-aware callers pass their own). Defaults to date-fns `PPP`. */
	readonly formatDate?: (date: Date) => string;
	/** Controlled popover state. Pair with `onOpenChange`; omit both for the uncontrolled popover. */
	readonly open?: boolean;
	/** Initial popover state when uncontrolled. */
	readonly defaultOpen?: boolean;
	/** Fired whenever the popover opens or closes (including after a date is picked). */
	readonly onOpenChange?: (open: boolean) => void;
	/** Fires with the picked day as `yyyy-MM-dd`. */
	readonly onValueChange?: (value: string) => void;
	/** Fires when the trigger loses focus, for a form library's touched state. */
	readonly onBlur?: React.FocusEventHandler<HTMLButtonElement>;
	/** Fires when the trigger takes focus. */
	readonly onFocus?: React.FocusEventHandler<HTMLButtonElement>;
	/** Per-usage copy, over the `datePicker` family (e.g. "Choose a start date"). */
	readonly labels?: UiKitLabelsOverride<"datePicker">;
}

/** A single-date field: a trigger button that opens a calendar in a popover. Its value is a `yyyy-MM-dd` string. */
const DatePicker = React.forwardRef<HTMLButtonElement, DatePickerProps>(function DatePicker(
	{
		id,
		name,
		value: valueProp,
		defaultValue,
		placeholder,
		disabled = false,
		loading = false,
		className,
		variant,
		size,
		ariaInvalid,
		ariaDescribedBy,
		ariaLabel,
		fromDate,
		toDate,
		formatDate = formatDisplayDate,
		open: openProp,
		defaultOpen = false,
		onOpenChange,
		onValueChange,
		onBlur,
		onFocus,
		labels: labelsOverride,
		label,
	},
	ref,
): React.JSX.Element {
	const generatedId = React.useId();
	const labels = useUiKitLabels("datePicker", labelsOverride);
	const [openState, setOpenState] = React.useState(defaultOpen);
	const isOpenControlled = openProp !== undefined;
	const open = isOpenControlled ? openProp : openState;

	const [valueState, setValueState] = React.useState(defaultValue);
	const isValueControlled = valueProp !== undefined;
	const value = isValueControlled ? valueProp : valueState;

	const selectedDate = React.useMemo(() => parseOptionalDate(value), [value]);
	const { boundsProps, isDateDisabled } = useCalendarBounds(fromDate, toDate);
	const state = resolveFieldState({ disabled, loading, ariaInvalid });
	// `defaultMonth` cannot be `undefined` under exactOptionalPropertyTypes, so
	// the pair is omitted entirely when nothing is selected (memoised: stable identity).
	const selectionProps = React.useMemo<CalendarSelectionProps>(
		() => (selectedDate === undefined ? NO_SELECTION : { selected: selectedDate, defaultMonth: selectedDate }),
		[selectedDate],
	);

	const handleOpenChange = React.useCallback(
		(nextOpen: boolean): void => {
			if (!isOpenControlled) {
				setOpenState(nextOpen);
			}
			onOpenChange?.(nextOpen);
		},
		[isOpenControlled, onOpenChange],
	);

	const handleSelect = React.useCallback(
		(date: Date | undefined): void => {
			if (date === undefined) {
				return;
			}
			const nextValue = formatDateInputString(date);
			if (!isValueControlled) {
				setValueState(nextValue);
			}
			onValueChange?.(nextValue);
			handleOpenChange(false);
		},
		[handleOpenChange, isValueControlled, onValueChange],
	);

	const isFloating = label !== undefined;
	const floatingTriggerId = id ?? generatedId;
	const triggerId = isFloating ? floatingTriggerId : id;
	const trigger = (
		<PopoverTrigger
			ref={ref}
			disabled={disabled || loading}
			render={
				<button
					type="button"
					id={triggerId}
					onBlur={onBlur}
					onFocus={onFocus}
					aria-label={ariaLabel}
					aria-describedby={ariaDescribedBy}
					data-loading={loading ? "" : undefined}
					className={cn(
						inputVariants({ variant, size, state: isFloating ? "default" : state }),
						"flex w-full items-center justify-between gap-2 text-left font-normal",
						selectedDate === undefined ? "text-muted-foreground" : "text-foreground",
						isFloating ? floatingLabelTriggerClasses : className,
					)}>
					<span className={cn("truncate", isFloating ? floatingLabelRestingHiddenClasses : undefined)}>
						{selectedDate !== undefined ? formatDate(selectedDate) : placeholder}
					</span>
					<CalendarIcon className="size-4 shrink-0 opacity-50" aria-hidden="true" />
				</button>
			}
		/>
	);

	return (
		<Popover open={open} onOpenChange={handleOpenChange}>
			{isFloating ? (
				<FloatingLabelFrame label={label} htmlFor={floatingTriggerId} state={state} size={size} filled={selectedDate !== undefined} className={className}>
					{trigger}
				</FloatingLabelFrame>
			) : (
				trigger
			)}
			<PopoverContent className="w-auto p-0" align="start" aria-label={labels.dialog}>
				<Calendar mode="single" onSelect={handleSelect} disabled={isDateDisabled} {...boundsProps} {...selectionProps} />
			</PopoverContent>
			{name !== undefined ? <input type="hidden" name={name} value={value ?? ""} readOnly /> : null}
		</Popover>
	);
});

export { DatePicker };
