import type { FieldState } from "@workspace/ui/lib/form/field-state";
import {
	floatingLabelFrameVariants,
	floatingLabelLegendClasses,
	floatingLabelLegendTextClasses,
	floatingLabelOutlineVariants,
	floatingLabelTextVariants,
} from "@workspace/ui/lib/form/field-variants";
import { cn } from "@workspace/ui/lib/core/utils";
import type { VariantProps } from "class-variance-authority";
import * as React from "react";

interface FloatingLabelFrameProps {
	/** The field's visible name. It rests inside the empty box and rises onto the outline on focus or once there is a value. */
	readonly label: React.ReactNode;
	/** The `id` of the control inside, which the label names. */
	readonly htmlFor: string;
	/** The field's visual state, as the control's `state` (`resolveFieldState`). */
	readonly state?: FieldState;
	/** The control's text size, so the resting label matches the text the field will hold. */
	readonly size?: VariantProps<typeof floatingLabelTextVariants>["size"];
	/** Rests the label on the first line of a multi-line control instead of centring it. */
	readonly multiline?: boolean;
	/**
	 * The control holds a value, for a control the frame cannot read one from (a date picker's picked day, a
	 * native select). Text controls, kit selects and groups with a leading addon are read without it.
	 */
	readonly filled?: boolean;
	/** Extra classes for the frame (layout: width, margins), merged last. */
	readonly className?: string | undefined;
	/** The control, drawn with `floatingLabelControlClasses` and a placeholder (`FLOATING_LABEL_BLANK_PLACEHOLDER` when it has none). */
	readonly children: React.ReactNode;
}

/**
 * The outlined box of a floating-label field: the control, its outline and its label. The label rests inside the
 * empty box and rises onto the top border, through a gap cut to its width, once the field has focus or a value.
 * `Input`, `Textarea`, `PasswordInput`, `SelectTrigger`, `DatePicker`, `NativeSelect` and `InputGroup` draw it
 * when given a `label`; a custom control can sit in it too.
 */
const FloatingLabelFrame = React.forwardRef<HTMLDivElement, FloatingLabelFrameProps>(function FloatingLabelFrame(
	{ label, htmlFor, state = "default", size, multiline = false, filled = false, className, children },
	ref,
): React.JSX.Element {
	return (
		<div
			ref={ref}
			data-slot="floating-label-field"
			data-state={state}
			data-filled={filled ? "true" : undefined}
			className={cn(floatingLabelFrameVariants({ state }), className)}>
			{children}
			<fieldset aria-hidden="true" data-slot="floating-label-outline" className={cn(floatingLabelOutlineVariants({ state }))}>
				<legend className={floatingLabelLegendClasses}>
					<span className={floatingLabelLegendTextClasses}>{label}</span>
				</legend>
			</fieldset>
			<label htmlFor={htmlFor} data-slot="floating-label" className={cn(floatingLabelTextVariants({ size, multiline, state }))}>
				{label}
			</label>
		</div>
	);
});

export { FloatingLabelFrame };
export type { FloatingLabelFrameProps };
