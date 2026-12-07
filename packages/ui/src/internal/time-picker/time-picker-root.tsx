"use client";

// The time picker root (plan F-09: split from components/time-picker.tsx). Its state is in `use-time-picker-root.ts`;
// this file applies the prop defaults, provides the context and renders the popover and the hidden form field.
//
// **Design:** the root composes small hooks (value state, registry, form reset, hidden field) instead of holding them
// (composition over a 260-line function); the parts depend only on the context it provides (Dependency Inversion).

import { Popover } from "@workspace/ui/components/popover";
import type { TimePickerTimeDisabled } from "@workspace/ui/lib/time-picker/time-grid";
import { formatTimeValue, type TimePickerGranularity, type TimePickerHourCycle, type TimePickerPeriodPosition } from "@workspace/ui/lib/time-picker/time-values";
import * as React from "react";

import { TimePickerContext } from "./time-picker-context";
import type { TimePickerI18nOverrides } from "./time-picker-i18n";
import { TimePickerContent } from "./time-picker-surfaces";
import { TimePickerTrigger } from "./time-picker-triggers";
import { useFormReset, useHiddenField, useTimePickerRootContext, type TimePickerRootOptions } from "./use-time-picker-root";

/** `aria-label`, `aria-labelledby` and `aria-describedby` land on the trigger or the input and name the panel. */
export interface TimePickerProps extends Pick<React.AriaAttributes, "aria-label" | "aria-labelledby" | "aria-describedby"> {
	/** Controlled value, `HH:mm` or `HH:mm:ss` in 24-hour time. `null` is empty. */
	readonly value?: string | null | undefined;
	/** Initial value when uncontrolled, and what a form reset restores. */
	readonly defaultValue?: string | null | undefined;
	/** Fires with the new value in the same format, or `null` when cleared. */
	readonly onValueChange?: ((value: string | null) => void) | undefined;
	/** Controlled popover state. */
	readonly open?: boolean | undefined;
	/** Initial popover state when uncontrolled. */
	readonly defaultOpen?: boolean | undefined;
	/** Fires when the popover opens or closes. */
	readonly onOpenChange?: ((open: boolean) => void) | undefined;
	/** `12` shows hours 12, 01 to 11 and adds the AM/PM column. */
	readonly hourCycle?: TimePickerHourCycle | undefined;
	/** The finest column, and the precision of the value. */
	readonly granularity?: TimePickerGranularity | undefined;
	/** Where AM/PM goes, in the text and in the columns. */
	readonly periodPosition?: TimePickerPeriodPosition | undefined;
	/** Hours offered, counted from 0 on the 24-hour scale. */
	readonly hourStep?: number | undefined;
	/** Minutes offered, counted from 0. */
	readonly minuteStep?: number | undefined;
	/** Seconds offered, counted from 0. */
	readonly secondStep?: number | undefined;
	/** Earliest selectable time, inclusive. After `max`, the window runs overnight. */
	readonly min?: string | undefined;
	/** Latest selectable time, inclusive. */
	readonly max?: string | undefined;
	/** Marks single times unavailable. Pass a stable function; it runs per candidate time. */
	readonly isTimeDisabled?: TimePickerTimeDisabled | undefined;
	/** Picks, Now and Clear stay a draft until OK; closing discards them. */
	readonly requireConfirm?: boolean | undefined;
	/** Fades the top and bottom of a column while more rows are scrolled out of view there. */
	readonly fade?: boolean | undefined;
	/** Disables every part and stops the popover opening. A disabled picker submits nothing. */
	readonly disabled?: boolean | undefined;
	/** Shows a busy trigger and blocks picking, e.g. while the allowed times load. */
	readonly loading?: boolean | undefined;
	/** The popover opens and the columns take focus, but no pick, key, Now or Clear changes the value. */
	readonly readOnly?: boolean | undefined;
	/** Sets `aria-invalid` on the trigger or the input, and `data-invalid` on the trigger. */
	readonly invalid?: boolean | undefined;
	/** Submits the value with a native form under this name. */
	readonly name?: string | undefined;
	/** Associates the field with a form elsewhere in the page. */
	readonly form?: string | undefined;
	/** Fails native form validation while empty. */
	readonly required?: boolean | undefined;
	/** The hidden form field, for form libraries that focus a field on error. */
	readonly inputRef?: React.Ref<HTMLInputElement> | undefined;
	/** Lands on the trigger or the input. */
	readonly id?: string | undefined;
	/** Per-usage copy and formatter overrides; the copy defaults come from `UiKitLabelsProvider`. */
	readonly i18n?: TimePickerI18nOverrides | undefined;
	/** Without children the picker renders a trigger and a popover; these reach the trigger. */
	readonly placeholder?: string | undefined;
	/** Classes for the default trigger. */
	readonly className?: string | undefined;
	/** Fired when the default trigger loses focus. */
	readonly onBlur?: React.FocusEventHandler<HTMLButtonElement> | undefined;
	/** Fired when the default trigger gains focus. */
	readonly onFocus?: React.FocusEventHandler<HTMLButtonElement> | undefined;
	/** The picker's parts: a trigger or an input, and the content with its columns and footer. */
	readonly children?: React.ReactNode;
}

/** A native `onChange` for the hidden field: it is written by the picker, never typed in. */
function ignoreFieldChange(): void {
	return;
}

/** The props with their defaults applied, as the root's state hooks read them. */
function rootOptionsOf(props: TimePickerProps): TimePickerRootOptions {
	return {
		value: props.value,
		defaultValue: props.defaultValue ?? null,
		onValueChange: props.onValueChange,
		open: props.open,
		defaultOpen: props.defaultOpen ?? false,
		onOpenChange: props.onOpenChange,
		hourCycle: props.hourCycle ?? 24,
		granularity: props.granularity ?? "minute",
		periodPosition: props.periodPosition ?? "end",
		hourStep: props.hourStep,
		minuteStep: props.minuteStep,
		secondStep: props.secondStep,
		min: props.min,
		max: props.max,
		isTimeDisabled: props.isTimeDisabled,
		requireConfirm: props.requireConfirm ?? false,
		fade: props.fade ?? true,
		disabled: props.disabled ?? false,
		loading: props.loading ?? false,
		readOnly: props.readOnly ?? false,
		invalid: props.invalid ?? false,
		required: props.required ?? false,
		id: props.id,
		label: props["aria-label"],
		labelledBy: props["aria-labelledby"],
		describedBy: props["aria-describedby"],
		i18n: props.i18n,
	};
}

/**
 * The time picker root. Without children it renders a trigger button and the
 * popover; compose `TimePickerTrigger` / `TimePickerInput`, `TimePickerContent`
 * or an inline `TimePickerPanel` for anything else. The ref lands on the
 * trigger or the input — the focusable control.
 */
export const TimePicker = React.forwardRef<HTMLElement, TimePickerProps>(function TimePicker(props, ref): React.JSX.Element {
	const { name, form, inputRef, placeholder, className, onBlur, onFocus, children } = props;
	const options = rootOptionsOf(props);
	const { context, registry, reset } = useTimePickerRootContext(options, ref);
	const hasField = name !== undefined || options.required;
	const { fieldRef, setFieldRef, handleFieldFocus } = useHiddenField(inputRef, registry);
	useFormReset(fieldRef, hasField, reset);

	return (
		<TimePickerContext.Provider value={context}>
			<Popover open={context.open} onOpenChange={context.setOpen}>
				{children === undefined ? (
					<>
						<TimePickerTrigger className={className} placeholder={placeholder} onBlur={onBlur} onFocus={onFocus} />
						<TimePickerContent />
					</>
				) : (
					children
				)}
			</Popover>
			{hasField ? (
				<input
					ref={setFieldRef}
					type="text"
					name={name}
					form={form}
					required={options.required}
					disabled={options.disabled}
					value={context.time === null ? "" : formatTimeValue(context.time, options.granularity)}
					onChange={ignoreFieldChange}
					tabIndex={-1}
					aria-hidden="true"
					data-slot="time-picker-field"
					onFocus={handleFieldFocus}
					className="pointer-events-none absolute size-px max-w-px opacity-0"
				/>
			) : null}
		</TimePickerContext.Provider>
	);
});
