"use client";

import { FloatingLabelFrame } from "@workspace/ui/components/floating-label-frame";
import { resolveFieldState } from "@workspace/ui/lib/form/field-state";
import { FLOATING_LABEL_BLANK_PLACEHOLDER, floatingLabelControlClasses, textareaVariants } from "@workspace/ui/lib/form/field-variants";
import { cn } from "@workspace/ui/lib/core/utils";
import type { VariantProps } from "class-variance-authority";
import * as React from "react";

type TextareaProps = React.ComponentProps<"textarea"> &
	VariantProps<typeof textareaVariants> & {
		/** Styles the field as busy. It does not disable it; set `disabled` too if typing should stop. */
		readonly loading?: boolean;
		/**
		 * A floating label: it rests on the first line of the empty box and rises onto the outline on focus or once
		 * there is a value, and the placeholder shows only while the field has focus. `className` then styles the
		 * outlined box. Without it the textarea is the plain box a separate `Label` names.
		 */
		readonly label?: React.ReactNode;
		/** With a `label`: extra classes for the textarea itself (`resize-none`, a `max-h-*`), since `className` styles the box. */
		readonly controlClassName?: string | undefined;
	};

/** The kit's multi-line field, a native `textarea` that grows with its content (`field-sizing: content`); cap it with `max-h-*`. */
const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(
	{ className, variant, size, loading = false, disabled, "aria-invalid": ariaInvalid, label, controlClassName, id, placeholder, ...props },
	ref,
): React.JSX.Element {
	const generatedId = React.useId();
	const state = resolveFieldState({ disabled, loading, ariaInvalid });

	if (label === undefined) {
		return (
			<textarea
				ref={ref}
				id={id}
				data-slot="textarea"
				disabled={disabled}
				aria-invalid={ariaInvalid}
				placeholder={placeholder}
				data-loading={loading ? "" : undefined}
				className={cn(textareaVariants({ variant, size, state }), className)}
				{...props}
			/>
		);
	}

	const controlId = id ?? generatedId;
	return (
		<FloatingLabelFrame label={label} htmlFor={controlId} state={state} size={size} multiline className={className}>
			<textarea
				ref={ref}
				id={controlId}
				data-slot="textarea"
				disabled={disabled}
				aria-invalid={ariaInvalid}
				placeholder={placeholder ?? FLOATING_LABEL_BLANK_PLACEHOLDER}
				data-loading={loading ? "" : undefined}
				className={cn(textareaVariants({ variant, size }), floatingLabelControlClasses, controlClassName)}
				{...props}
			/>
		</FloatingLabelFrame>
	);
});

export { Textarea, textareaVariants };
export type { TextareaProps };
