"use client";

import { Input as InputPrimitive } from "@base-ui/react/input";
import { FloatingLabelFrame } from "@workspace/ui/components/floating-label-frame";
import { resolveFieldState } from "@workspace/ui/lib/form/field-state";
import { FLOATING_LABEL_BLANK_PLACEHOLDER, floatingLabelControlClasses, inputVariants } from "@workspace/ui/lib/form/field-variants";
import { cn } from "@workspace/ui/lib/core/utils";
import type { VariantProps } from "class-variance-authority";
import * as React from "react";

type InputProps = Omit<React.ComponentProps<"input">, "size"> &
	VariantProps<typeof inputVariants> & {
		/** Styles the field as busy while something is checked. It does not disable the field; set `disabled` too if typing should stop. */
		readonly loading?: boolean;
		/**
		 * A floating label: it rests inside the empty box and rises onto the outline on focus or once there is a
		 * value, and the placeholder shows only while the field has focus. `className` then styles the outlined
		 * box (its width and margins). Without it the input is the plain box a separate `Label` names.
		 */
		readonly label?: React.ReactNode;
		/** With a `label`: extra classes for the typed text (a code's `font-mono uppercase`), since `className` styles the box. */
		readonly controlClassName?: string | undefined;
	};

/** The kit's single-line text field, a native `input` on Base UI. Every native attribute passes through; `aria-invalid`, `disabled` and `loading` set its state. */
const Input = React.forwardRef<HTMLInputElement, InputProps>(function Input(
	{ className, type, variant, size, loading = false, disabled, "aria-invalid": ariaInvalid, label, controlClassName, id, placeholder, ...props },
	ref,
): React.JSX.Element {
	const generatedId = React.useId();
	const state = resolveFieldState({ disabled, loading, ariaInvalid });

	if (label === undefined) {
		return (
			<InputPrimitive
				ref={ref}
				id={id}
				type={type}
				data-slot="input"
				disabled={disabled}
				aria-invalid={ariaInvalid}
				placeholder={placeholder}
				data-loading={loading ? "" : undefined}
				className={cn(inputVariants({ variant, size, state }), className)}
				{...props}
			/>
		);
	}

	const controlId = id ?? generatedId;
	return (
		<FloatingLabelFrame label={label} htmlFor={controlId} state={state} size={size} className={className}>
			<InputPrimitive
				ref={ref}
				id={controlId}
				type={type}
				data-slot="input"
				disabled={disabled}
				aria-invalid={ariaInvalid}
				placeholder={placeholder ?? FLOATING_LABEL_BLANK_PLACEHOLDER}
				data-loading={loading ? "" : undefined}
				className={cn(inputVariants({ variant, size }), floatingLabelControlClasses, controlClassName)}
				{...props}
			/>
		</FloatingLabelFrame>
	);
});

export { Input, inputVariants };
export type { InputProps };
