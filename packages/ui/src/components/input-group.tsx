"use client";

import { Button } from "@workspace/ui/components/button";
import { FloatingLabelFrame } from "@workspace/ui/components/floating-label-frame";
import { Input, type InputProps } from "@workspace/ui/components/input";
import { Textarea } from "@workspace/ui/components/textarea";
import { cn } from "@workspace/ui/lib/core/utils";
import { floatingLabelInputGroupClasses } from "@workspace/ui/lib/form/field-variants";
import { cva, type VariantProps } from "class-variance-authority";
import * as React from "react";

const inputGroupVariants = cva(
	"group/input-group relative flex h-9 w-full min-w-0 items-center rounded-md outline-none has-[>[data-align=block-end]]:h-auto has-[>[data-align=block-end]]:flex-col has-[>[data-align=block-start]]:h-auto has-[>[data-align=block-start]]:flex-col has-[>textarea]:h-auto has-[>[data-align=block-end]]:[&>input]:pt-3 has-[>[data-align=block-start]]:[&>input]:pb-3 has-[>[data-align=inline-end]]:[&>input]:pe-1.5 has-[>[data-align=inline-start]]:[&>input]:ps-1.5",
	{
		variants: {
			/** `outline`: the group draws its own border, focus ring and invalid ring. `bare`: none, for a group inside a frame that draws them (a `FloatingLabelFrame`). */
			variant: {
				outline:
					"border border-input shadow-xs transition-[color,box-shadow] in-data-[slot=combobox-content]:focus-within:border-inherit in-data-[slot=combobox-content]:focus-within:ring-0 has-[[data-slot=input-group-control]:focus-visible]:border-ring has-[[data-slot=input-group-control]:focus-visible]:ring-3 has-[[data-slot=input-group-control]:focus-visible]:ring-ring/50 has-[[data-slot][aria-invalid=true]]:border-destructive has-[[data-slot][aria-invalid=true]]:ring-3 has-[[data-slot][aria-invalid=true]]:ring-destructive/20 dark:bg-input/30 dark:has-[[data-slot][aria-invalid=true]]:ring-destructive/40",
				bare: "",
			},
		},
		defaultVariants: {
			variant: "outline",
		},
	},
);

type InputGroupProps = React.ComponentProps<"div"> &
	VariantProps<typeof inputGroupVariants> & {
		/**
		 * A floating label on the group's outline, given with `htmlFor`: it rests inside the empty box and rises on
		 * focus or once the control holds a value; a leading addon ("RM") keeps it raised. `className` then styles
		 * the outlined box. Without it a separate `Label` names the group's control.
		 */
		readonly label?: React.ReactNode;
		/** With `label`: the `id` of the group's control, which the label names. The label is drawn only with both. */
		readonly htmlFor?: string | undefined;
	};

/** One border around a control and its addons. Focus and `aria-invalid` on the control style the whole group. */
const InputGroup = React.forwardRef<HTMLDivElement, InputGroupProps>(function InputGroup({ className, variant, label, htmlFor, ...props }, ref): React.JSX.Element {
	if (label === undefined || htmlFor === undefined) {
		return <div ref={ref} data-slot="input-group" role="group" className={cn(inputGroupVariants({ variant }), className)} {...props} />;
	}
	return (
		<FloatingLabelFrame label={label} htmlFor={htmlFor} className={className}>
			<div ref={ref} data-slot="input-group" role="group" className={cn(inputGroupVariants({ variant: "bare" }), floatingLabelInputGroupClasses)} {...props} />
		</FloatingLabelFrame>
	);
});

const inputGroupAddonVariants = cva(
	"flex h-auto cursor-text items-center justify-center gap-2 py-1.5 text-sm font-medium text-muted-foreground select-none group-data-[disabled=true]/input-group:opacity-50 [&>kbd]:rounded-[calc(var(--radius)-5px)] [&>svg:not([class*='size-'])]:size-4",
	{
		variants: {
			/** Where the addon sits: `inline-start`, `inline-end`, `block-start` or `block-end`. */
			align: {
				"inline-start": "order-first ps-2 has-[>button]:-ms-1 has-[>kbd]:ms-(--input-group-kbd-nudge)",
				"inline-end": "order-last pe-2 has-[>button]:-me-1 has-[>kbd]:me-(--input-group-kbd-nudge)",
				"block-start": "order-first w-full justify-start px-2.5 pt-2 group-has-[>input]/input-group:pt-2 [.border-b]:pb-2",
				"block-end": "order-last w-full justify-start px-2.5 pb-2 group-has-[>input]/input-group:pb-2 [.border-t]:pt-2",
			},
		},
		defaultVariants: {
			align: "inline-start",
		},
	},
);

/** Holds icons, text or buttons beside (`inline-start`, `inline-end`) or above and below (`block-start`, `block-end`) the control. Clicking its padding focuses the input. */
const InputGroupAddon = React.forwardRef<HTMLDivElement, React.ComponentProps<"div"> & VariantProps<typeof inputGroupAddonVariants>>(function InputGroupAddon(
	{ className, align = "inline-start", onPointerDown, ...props },
	ref,
): React.JSX.Element {
	// Clicking the addon's padding focuses the group's input; the consumer's
	// own `onPointerDown` is composed, never clobbered.
	const handlePointerDown = React.useCallback(
		(event: React.PointerEvent<HTMLDivElement>): void => {
			onPointerDown?.(event);
			const target = event.target;
			if (target instanceof HTMLElement && target.closest("button")) {
				return;
			}
			event.currentTarget.parentElement?.querySelector("input")?.focus();
		},
		[onPointerDown],
	);

	return (
		<div
			ref={ref}
			role="group"
			data-slot="input-group-addon"
			data-align={align}
			className={cn(inputGroupAddonVariants({ align }), className)}
			{...props}
			onPointerDown={handlePointerDown}
		/>
	);
});

const inputGroupButtonVariants = cva("flex items-center gap-2 text-sm shadow-none", {
	variants: {
		/** The button's size: `xs` by default, or an `icon-*` size for icon-only actions. */
		size: {
			xs: "h-6 gap-1 rounded-[calc(var(--radius)-5px)] px-1.5 [&>svg:not([class*='size-'])]:size-3.5",
			sm: "",
			"icon-xs": "size-6 rounded-[calc(var(--radius)-5px)] p-0 has-[>svg]:p-0",
			"icon-sm": "size-8 p-0 has-[>svg]:p-0",
		},
	},
	defaultVariants: {
		size: "xs",
	},
});

/** A compact ghost button inside an addon. Defaults to `type="button"`, so it never submits the form by accident. */
const InputGroupButton = React.forwardRef<
	HTMLButtonElement,
	Omit<React.ComponentProps<typeof Button>, "size" | "type"> &
		VariantProps<typeof inputGroupButtonVariants> & {
			/** The button's type; `button` by default, so it never submits the form by accident. */
			type?: "button" | "submit" | "reset";
		}
>(function InputGroupButton({ className, type = "button", variant = "ghost", size = "xs", ...props }, ref): React.JSX.Element {
	return <Button ref={ref} type={type} data-size={size} variant={variant} className={cn(inputGroupButtonVariants({ size }), className)} {...props} />;
});

/** Non-interactive text in an addon: a prefix such as `https://`, a unit such as `kg`, or a count. */
const InputGroupText = React.forwardRef<HTMLSpanElement, React.ComponentProps<"span">>(function InputGroupText({ className, ...props }, ref): React.JSX.Element {
	return (
		<span
			ref={ref}
			className={cn("flex items-center gap-2 text-sm text-muted-foreground [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4", className)}
			{...props}
		/>
	);
});

/** The group's single-line control: an `Input` without its own border. The group is the outlined box, so the control takes no `label`. */
const InputGroupInput = React.forwardRef<HTMLInputElement, Omit<InputProps, "label">>(function InputGroupInput({ className, ...props }, ref): React.JSX.Element {
	return (
		<Input
			ref={ref}
			data-slot="input-group-control"
			className={cn("flex-1 rounded-none border-0 bg-transparent shadow-none ring-0 focus-visible:ring-0 aria-invalid:ring-0 dark:bg-transparent", className)}
			{...props}
		/>
	);
});

/** The group's multi-line control, for composers with a toolbar above or below the text. */
const InputGroupTextarea = React.forwardRef<HTMLTextAreaElement, React.ComponentProps<"textarea">>(function InputGroupTextarea(
	{ className, ...props },
	ref,
): React.JSX.Element {
	return (
		<Textarea
			ref={ref}
			data-slot="input-group-control"
			className={cn("flex-1 resize-none rounded-none border-0 bg-transparent py-2 shadow-none ring-0 focus-visible:ring-0 aria-invalid:ring-0 dark:bg-transparent", className)}
			{...props}
		/>
	);
});

export { InputGroup, inputGroupVariants, InputGroupAddon, InputGroupButton, InputGroupText, InputGroupInput, InputGroupTextarea };
