"use client";

// The controls that show the value and open the picker: the value text, the trigger button and the typable input
// (plan F-09: split from components/time-picker.tsx). Text parsing lives in `time-picker-typing.ts`.
//
// **Design:** presentational components over the context (Single Responsibility); each registers itself as the
// picker's focus target through the context, never by reaching into the root (Dependency Inversion).

import { Button } from "@workspace/ui/components/button";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@workspace/ui/components/input-group";
import { PopoverTrigger } from "@workspace/ui/components/popover";
import { assignRef } from "@workspace/ui/lib/core/merge-refs";
import { cn } from "@workspace/ui/lib/core/utils";
import type { TimeStepDirection } from "@workspace/ui/lib/time-picker/time-grid";
import { ClockIcon } from "lucide-react";
import * as React from "react";
import { flushSync } from "react-dom";

import { useTimePickerContext, type TimePickerContextValue } from "./time-picker-context";
import { inputMask, readTyped, steppedTime } from "./time-picker-typing";
import { timePickerInputVariants, timePickerTriggerVariants } from "./time-picker-variants";

export type TimePickerValueProps = Omit<React.ComponentPropsWithoutRef<"span">, "children"> & {
	/** Shown while there is no value. */
	readonly placeholder?: React.ReactNode;
};

export type TimePickerTriggerProps = Omit<React.ComponentPropsWithoutRef<typeof Button>, "className"> & {
	/** Shown while there is no value. */
	readonly placeholder?: React.ReactNode;
	/** Classes for the trigger button. */
	readonly className?: string | undefined;
};

export type TimePickerInputProps = Omit<React.ComponentPropsWithoutRef<typeof InputGroupInput>, "value" | "defaultValue">;

/** A ref callback that registers the node as the picker's focus target and forwards it. */
function useFocusTargetRef<TElement extends HTMLElement>(context: TimePickerContextValue, ref: React.ForwardedRef<TElement>): (node: TElement | null) => void {
	const { registerFocusTarget } = context;
	return React.useCallback(
		(node: TElement | null): void => {
			registerFocusTarget(node);
			assignRef(ref, node);
		},
		[registerFocusTarget, ref],
	);
}

/** The committed value as text, or the placeholder. For custom trigger content. */
export const TimePickerValue = React.forwardRef<HTMLSpanElement, TimePickerValueProps>(function TimePickerValue({ placeholder, className, ...props }, ref): React.JSX.Element {
	const context = useTimePickerContext("TimePickerValue");
	return (
		<span
			ref={ref}
			id={`${context.id}-value`}
			data-slot="time-picker-value"
			data-placeholder={context.time === null ? "" : undefined}
			className={cn("truncate", className)}
			{...props}>
			{context.time === null ? (placeholder ?? context.i18n.labels.placeholder) : context.format(context.time)}
		</span>
	);
});

/** A kit Button that opens the picker. Children replace the value and icon. */
export const TimePickerTrigger = React.forwardRef<HTMLButtonElement, TimePickerTriggerProps>(function TimePickerTrigger(
	{ className, variant = "outline", placeholder, children, "aria-labelledby": labelledByProp, ...props },
	ref,
): React.JSX.Element {
	const context = useTimePickerContext("TimePickerTrigger");
	const setRef = useFocusTargetRef(context, ref);
	const labelledBy = labelledByProp ?? context.labelledBy;
	/* `loading` disables the Button itself, with its spinner. */
	const buttonDisabled = context.disabled && !context.loading;
	const content =
		children === undefined ? (
			<>
				<TimePickerValue placeholder={placeholder} />
				<span data-icon="inline-end" aria-hidden="true" className="flex text-muted-foreground">
					<ClockIcon aria-hidden="true" />
				</span>
			</>
		) : (
			children
		);

	return (
		<PopoverTrigger
			ref={setRef}
			id={context.id}
			render={
				<Button
					variant={variant}
					disabled={buttonDisabled}
					loading={context.loading}
					aria-label={context.label}
					aria-describedby={context.describedBy}
					aria-invalid={context.invalid ? true : undefined}
					data-invalid={context.invalid ? "" : undefined}
					{...props}
					/* The value stays in the name: a label alone replaces a button's text. */
					aria-labelledby={labelledBy === undefined ? undefined : `${labelledBy} ${context.id}-value`}
					id={context.id}
					data-slot="time-picker-trigger"
					data-placeholder={context.time === null ? "" : undefined}
					className={cn(timePickerTriggerVariants({ state: context.state }), className)}
				/>
			}>
			{content}
		</PopoverTrigger>
	);
});

/** The input's edit state and its stable handlers. */
interface TypedInput {
	readonly shown: string;
	readonly handleChange: (event: React.ChangeEvent<HTMLInputElement>) => void;
	readonly handleBlur: (event: React.FocusEvent<HTMLInputElement>) => void;
	readonly handleKeyDown: (event: React.KeyboardEvent<HTMLInputElement>) => void;
}

/**
 * The input's text while editing and its key handling: text is read on blur and Enter; ArrowUp and ArrowDown step to
 * the next selectable time and Alt+ArrowDown opens the popover. The handlers read this render's text and value through
 * refs, so the input gets stable props (`react/jsx-no-bind`).
 */
function useTypedInput(context: TimePickerContextValue, props: Pick<TimePickerInputProps, "onBlur" | "onKeyDown" | "onChange">): TypedInput {
	const { onBlur, onKeyDown, onChange } = props;
	/* `null` while the field shows the value rather than an edit in progress. */
	const [text, setText] = React.useState<string | null>(null);
	const formatted = context.time === null ? "" : context.format(context.time);

	const read = (): void => {
		if (text === null) {
			return;
		}
		setText(null);
		const result = readTyped(context, text, formatted);
		if (result.kind !== "none") {
			context.commit(result.kind === "clear" ? null : result.time);
		}
	};

	const step = (direction: TimeStepDirection): void => {
		const next = steppedTime(context, text, direction);
		setText(null);
		if (next !== null) {
			context.commit(next);
		}
	};

	const keyDown = (event: React.KeyboardEvent<HTMLInputElement>): void => {
		onKeyDown?.(event);
		if (event.defaultPrevented) {
			return;
		}
		if (event.key === "Enter") {
			/* Flushed, so an implicit form submit reads the new value. */
			flushSync(read);
		} else if (event.key === "Escape" && text !== null) {
			event.preventDefault();
			setText(null);
		} else if (event.altKey && event.key === "ArrowDown") {
			event.preventDefault();
			read();
			context.setOpen(true);
		} else if ((event.key === "ArrowUp" || event.key === "ArrowDown") && !event.altKey && !context.readOnly) {
			event.preventDefault();
			step(event.key === "ArrowUp" ? 1 : -1);
		}
	};

	const blur = (event: React.FocusEvent<HTMLInputElement>): void => {
		onBlur?.(event);
		read();
	};

	const blurRef = React.useRef(blur);
	const keyDownRef = React.useRef(keyDown);
	React.useLayoutEffect((): void => {
		blurRef.current = blur;
		keyDownRef.current = keyDown;
	});

	const handleChange = React.useCallback(
		(event: React.ChangeEvent<HTMLInputElement>): void => {
			onChange?.(event);
			setText(event.target.value);
		},
		[onChange],
	);
	const handleBlur = React.useCallback((event: React.FocusEvent<HTMLInputElement>): void => {
		blurRef.current(event);
	}, []);
	const handleKeyDown = React.useCallback((event: React.KeyboardEvent<HTMLInputElement>): void => {
		keyDownRef.current(event);
	}, []);

	return { shown: text ?? formatted, handleChange, handleBlur, handleKeyDown };
}

/**
 * A typable field with a clock button that opens the picker. Text is read on
 * blur and Enter; ArrowUp and ArrowDown step to the next selectable time and
 * Alt+ArrowDown opens the popover.
 */
export const TimePickerInput = React.forwardRef<HTMLInputElement, TimePickerInputProps>(function TimePickerInput(
	{ className, placeholder, onBlur, onKeyDown, onChange, ...props },
	ref,
): React.JSX.Element {
	const context = useTimePickerContext("TimePickerInput");
	const { shown, handleChange, handleBlur, handleKeyDown } = useTypedInput(context, { onBlur, onKeyDown, onChange });
	const setRef = useFocusTargetRef(context, ref);

	return (
		<InputGroup data-slot="time-picker-input" data-disabled={context.disabled ? "" : undefined} className={cn(timePickerInputVariants({ state: context.state }), className)}>
			<InputGroupInput
				value={shown}
				placeholder={placeholder ?? inputMask(context)}
				disabled={context.disabled}
				readOnly={context.readOnly}
				required={context.required}
				autoComplete="off"
				autoCorrect="off"
				autoCapitalize="off"
				spellCheck={false}
				aria-keyshortcuts="Alt+ArrowDown"
				aria-label={context.label}
				aria-labelledby={context.labelledBy}
				aria-describedby={context.describedBy}
				aria-invalid={context.invalid ? true : undefined}
				className="tabular-nums"
				onChange={handleChange}
				onBlur={handleBlur}
				onKeyDown={handleKeyDown}
				{...props}
				id={context.id}
				ref={setRef}
			/>
			<InputGroupAddon align="inline-end">
				<PopoverTrigger
					render={<InputGroupButton size="icon-xs" disabled={context.disabled} aria-label={context.i18n.labels.openPicker} data-slot="time-picker-input-trigger" />}>
					<ClockIcon aria-hidden="true" />
				</PopoverTrigger>
			</InputGroupAddon>
		</InputGroup>
	);
});
