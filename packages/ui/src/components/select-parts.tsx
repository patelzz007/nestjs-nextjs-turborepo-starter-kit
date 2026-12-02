"use client";

import { Select as SelectPrimitive } from "@base-ui/react/select";
import { Button } from "@workspace/ui/components/button";
import { FloatingLabelFrame } from "@workspace/ui/components/floating-label-frame";
import { useStopPointerEvents } from "@workspace/ui/hooks/use-stop-pointer-events";
import { resolveFieldState } from "@workspace/ui/lib/form/field-state";
import {
	type CollectionItemActiveState,
	floatingLabelSelectValueRestingClasses,
	floatingLabelTriggerClasses,
	resolveCollectionItemActiveClasses,
	resolveCollectionItemDensityClasses,
	selectTriggerVariants,
} from "@workspace/ui/lib/form/field-variants";
import { assignRef } from "@workspace/ui/lib/core/merge-refs";
import { cn } from "@workspace/ui/lib/core/utils";
import { CheckIcon, ChevronDownIcon, ChevronUpIcon, XIcon } from "lucide-react";
import * as React from "react";
import { useCallback } from "react";
import { z } from "zod";

import { CollectionEmptyAction, CollectionItemLabel, CollectionLoading, CollectionOverflowPill, useCappedChildren } from "./collection-shared";
import { type SelectSize, useSelectContext, useSelectLabels } from "./select-context";

/** Static render elements — hoisted so every trigger/item reuses one element instead of allocating per render. */
const SELECT_TRIGGER_ICON = <ChevronDownIcon className="pointer-events-none size-4 shrink-0 text-muted-foreground" />;
const SELECT_ITEM_INDICATOR = <span className="pointer-events-none absolute inset-e-2 flex size-4 items-center justify-center" />;

// ── Value ───────────────────────────────────────────────────────────────────

export interface SelectValueProps {
	/** Custom renderer for the selected value, e.g. avatars/badges (feature 5). */
	readonly formatValue?: (value: string) => React.ReactNode;
	/** The placeholder shown when nothing is selected (feature 6). */
	readonly placeholder?: React.ReactNode;
}

/**
 * Renders the currently selected value's label. When `formatValue` is set the
 * wrapper takes over rendering (rich content such as avatars/badges, with a
 * muted placeholder); otherwise base-ui resolves the label from the Root's
 * required `items` list. It cannot read it from the `SelectItem` children —
 * those are only mounted while the popup is open.
 */
export const SelectValue = React.forwardRef<
	HTMLSpanElement,
	SelectValueProps & {
		/** Classes for the value's text. */
		readonly className?: string;
		/** Custom content in place of the chosen option's label. */
		readonly children?: React.ReactNode;
	}
>(function SelectValue({ className, formatValue, placeholder, children }, ref): React.JSX.Element {
	return (
		<SelectPrimitive.Value ref={ref} data-slot="select-value" placeholder={placeholder} className={cn("flex min-w-0 flex-1 items-center gap-1.5 text-start", className)}>
			{formatValue !== undefined
				? (value: string | null): React.ReactNode => {
						if (value == null) {
							return placeholder === undefined ? null : <span className="truncate text-muted-foreground">{placeholder}</span>;
						}
						return <span className="truncate">{formatValue(value)}</span>;
					}
				: children}
		</SelectPrimitive.Value>
	);
});

// ── Trigger ─────────────────────────────────────────────────────────────────

export interface SelectTriggerProps extends Omit<SelectPrimitive.Trigger.Props, "className"> {
	/** Density override — falls back to the Root's `size`. */
	readonly size?: SelectSize;
	/** Stretch the trigger to the full width of its container (feature 11). Defaults to true for form fields. */
	readonly fullWidth?: boolean;
	/**
	 * A floating label: it rests inside the empty trigger (the placeholder hidden in its place) and rises onto the
	 * outline on focus, while the list is open, or once a value is chosen. `className` then styles the outlined box.
	 */
	readonly label?: React.ReactNode;
	/** Classes for the trigger, or for the outlined box when it has a `label`. */
	readonly className?: string | undefined;
}

/** The button that opens the list and shows the value (through `SelectValue` or `SelectChips`). Name it with a label or `aria-label`. */
export const SelectTrigger = React.forwardRef<HTMLButtonElement, SelectTriggerProps>(function SelectTrigger(
	{ className, children, size: sizeProp, fullWidth = true, disabled, label, id, ...props },
	ref,
): React.JSX.Element {
	const generatedId = React.useId();
	const context = useSelectContext();
	const size = sizeProp ?? context.size;

	// aria-label on the Root cannot reach the DOM (the Root renders nothing), so
	// the context threads it to the trigger here. An explicit trigger-level
	// aria-label always wins (improvement 3). Same for `aria-invalid` (rule 18).
	const triggerLabel = props["aria-label"] ?? context.ariaLabel;
	const triggerInvalid = props["aria-invalid"] ?? (context.invalid ? true : undefined);
	const fieldState = resolveFieldState({ disabled, loading: context.loading, ariaInvalid: triggerInvalid });

	const setRefs = useCallback(
		(node: HTMLButtonElement | null): void => {
			context.registerTrigger(node);
			assignRef(ref, node);
		},
		[context, ref],
	);

	if (label === undefined) {
		return (
			<SelectPrimitive.Trigger
				ref={setRefs}
				id={id}
				aria-label={triggerLabel}
				aria-invalid={triggerInvalid}
				data-slot="select-trigger"
				data-size={size}
				className={cn(selectTriggerVariants({ size, state: fieldState }), fullWidth ? "w-full" : "w-fit", className)}
				{...props}>
				{children}
				<SelectPrimitive.Icon render={SELECT_TRIGGER_ICON} />
			</SelectPrimitive.Trigger>
		);
	}

	const triggerId = id ?? generatedId;
	return (
		<FloatingLabelFrame label={label} htmlFor={triggerId} state={fieldState} size={size} className={cn(fullWidth ? "w-full" : "w-fit", className)}>
			<SelectPrimitive.Trigger
				ref={setRefs}
				id={triggerId}
				aria-label={triggerLabel}
				aria-invalid={triggerInvalid}
				data-slot="select-trigger"
				data-size={size}
				className={cn(selectTriggerVariants({ size }), floatingLabelTriggerClasses, floatingLabelSelectValueRestingClasses)}
				{...props}>
				{children}
				<SelectPrimitive.Icon render={SELECT_TRIGGER_ICON} />
			</SelectPrimitive.Trigger>
		</FloatingLabelFrame>
	);
});

// ── Clear (feature 7) ───────────────────────────────────────────────────────

export interface SelectClearProps {
	/** Accessible name for the icon-only affordance — defaults to the Root's `labels.clearSelection`. */
	readonly ariaLabel?: string;
	/** Fired when the clear affordance is activated. The smart component owns the outcome (rule 9/10). */
	readonly onClear: () => void;
	/** Classes for the clear button. */
	readonly className?: string;
}

/**
 * A pointer-assisted clear button rendered *inside* the trigger. It is a
 * `<span role="button">` (a real `<button>` inside the trigger `<button>`
 * would be invalid HTML) and stops event propagation so the trigger doesn't
 * toggle. Render it only when a value is selected — the smart component knows.
 */
export const SelectClear = React.forwardRef<HTMLSpanElement, SelectClearProps>(function SelectClear({ ariaLabel, onClear, className }, ref): React.JSX.Element {
	const labels = useSelectLabels();
	// Shared stop-propagation handlers (with SelectChip) so the trigger never
	// toggles when the affordance is clicked (see hooks/use-stop-pointer-events).
	const { handlePointerDown, handleClick } = useStopPointerEvents(onClear);

	return (
		<span
			ref={ref}
			role="button"
			tabIndex={-1}
			aria-label={ariaLabel ?? labels.clearSelection}
			data-slot="select-clear"
			onPointerDown={handlePointerDown}
			onClick={handleClick}
			className={cn(
				"-me-1 inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-sm text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
				className,
			)}>
			<XIcon className="pointer-events-none size-3.5" />
		</span>
	);
});

// ── Multi-select chips (feature: multi) ────────────────────────────────────

export interface SelectChipsProps extends React.ComponentPropsWithoutRef<"div"> {
	/** Caps the number of visible chips; extras collapse into a “+N” pill (rule 11). */
	readonly maxChips?: number;
	/** Accessible label for the collapsed “+N” pill — defaults to the Root's `labels.moreSelected`. */
	readonly overflowLabel?: string;
}

/** The chosen values as removable chips inside the trigger, for `multiple`. */
export const SelectChips = React.forwardRef<HTMLDivElement, SelectChipsProps>(function SelectChips(
	{ className, children, maxChips, overflowLabel, ...props },
	ref,
): React.JSX.Element {
	const labels = useSelectLabels();
	const { visibleChildren, hiddenCount } = useCappedChildren(children, maxChips);

	return (
		<div ref={ref} data-slot="select-chips" className={cn("flex min-w-0 flex-1 flex-wrap items-center gap-1", className)} {...props}>
			{visibleChildren}
			<CollectionOverflowPill slot="select-chips-overflow" label={overflowLabel ?? labels.moreSelected} hiddenCount={hiddenCount} />
		</div>
	);
});

export interface SelectChipProps {
	/** The display label — the smart component resolves it via its value→label map. */
	readonly label: React.ReactNode;
	/** The stored value, handed back to `onRemove` so the smart component needs no per-chip closure (rule 16). */
	readonly value: string;
	/** Accessible name for the remove affordance; defaults to the Root's `labels.removeOption(value)`. */
	readonly removeLabel?: string;
	/** Fired with the chip's `value` when the remove affordance is activated (rule 9/10). */
	readonly onRemove: (value: string) => void;
	/** Classes for the chip. */
	readonly className?: string;
}

/**
 * A single selected-value chip. The remove affordance is a `<span role="button">`
 * (a real `<button>` inside the trigger `<button>` would be invalid HTML) and
 * stops event propagation so the trigger doesn't toggle. Rendered by the smart
 * component — it knows the value and the label (rule 9/10). The chip passes its
 * `value` back to `onRemove`, so the smart component binds one stable callback.
 */
export const SelectChip = React.memo(
	React.forwardRef<HTMLDivElement, SelectChipProps>(function SelectChip({ className, label, value, removeLabel, onRemove, ...props }, ref): React.JSX.Element {
		const labels = useSelectLabels();
		const derivedLabel = removeLabel ?? labels.removeOption(value);

		// The activation callback is memoized FIRST (deps onRemove/value) so the
		// hook's click handler stays referentially stable across renders — the
		// same identity the pre-hook `useCallback` guaranteed (rule 16). The chip
		// reports its own `value`, so the smart component binds one stable
		// `onRemove`; the span's events are contained so the trigger never toggles.
		const handleRemoveChip = useCallback((): void => {
			onRemove(value);
		}, [onRemove, value]);
		const { handlePointerDown, handleClick: handleRemove } = useStopPointerEvents(handleRemoveChip);

		return (
			<div
				ref={ref}
				data-slot="select-chip"
				data-value={value}
				className={cn("flex h-5.5 w-fit items-center justify-center gap-1 rounded-sm bg-muted px-1.5 text-xs font-medium whitespace-nowrap text-foreground", className)}
				{...props}>
				<span className="truncate">{label}</span>
				<span
					role="button"
					tabIndex={-1}
					aria-label={derivedLabel}
					data-slot="select-chip-remove"
					onPointerDown={handlePointerDown}
					onClick={handleRemove}
					className="-me-1 inline-flex size-4 shrink-0 cursor-pointer items-center justify-center rounded-sm text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
					<XIcon className="pointer-events-none size-3" />
				</span>
			</div>
		);
	}),
);

export interface SelectClearAllProps {
	/** Accessible name for the icon-only affordance — defaults to the Root's `labels.clearAll`. */
	readonly ariaLabel?: string;
	/** Fired when every selection is cleared. The smart component owns the outcome (rule 9/10). */
	readonly onClearAll: () => void;
	/** Classes for the clear-all button. */
	readonly className?: string;
}

/**
 * Clears every selection. Rendered *beside* the trigger by the smart component
 * when anything is selected (a real `<button>` — it lives outside the trigger).
 */
export const SelectClearAll = React.forwardRef<HTMLButtonElement, SelectClearAllProps & React.ComponentPropsWithoutRef<"button">>(function SelectClearAll(
	{ className, ariaLabel, onClearAll, type = "button", children, ...props },
	ref,
): React.JSX.Element {
	const labels = useSelectLabels();
	return (
		<Button
			ref={ref}
			type={type}
			variant="ghost"
			size="icon-xs"
			aria-label={ariaLabel ?? labels.clearAll}
			data-slot="select-clear-all"
			onClick={onClearAll}
			className={cn("text-muted-foreground hover:bg-muted hover:text-foreground", className)}
			{...props}>
			{children ?? <XIcon className="pointer-events-none size-3.5" />}
		</Button>
	);
});

// ── Content ─────────────────────────────────────────────────────────────────

export interface SelectContentProps
	extends SelectPrimitive.Popup.Props, Pick<SelectPrimitive.Positioner.Props, "align" | "alignOffset" | "side" | "sideOffset" | "alignItemWithTrigger"> {
	/** Overrides the Root's `labels.loading` for the spinner row (feature 1). */
	readonly loadingLabel?: string;
}

/** The popup: a portal, a positioner and the list in one part. `alignItemWithTrigger={false}` opens it below the trigger instead of over it. */
export const SelectContent = React.forwardRef<HTMLDivElement, SelectContentProps>(function SelectContent(
	{ className, children, side = "bottom", sideOffset = 4, align = "center", alignOffset = 0, alignItemWithTrigger = false, loadingLabel, ...props },
	ref,
): React.JSX.Element {
	const context = useSelectContext();
	return (
		<SelectPrimitive.Portal>
			<SelectPrimitive.Positioner
				side={side}
				sideOffset={sideOffset}
				align={align}
				alignOffset={alignOffset}
				alignItemWithTrigger={alignItemWithTrigger}
				className="isolate z-popover">
				<SelectPrimitive.Popup
					ref={ref}
					data-slot="select-content"
					className={cn(
						"relative isolate z-popover max-h-(--available-height) w-(--anchor-width) min-w-36 origin-(--transform-origin) overflow-x-hidden overflow-y-auto rounded-md bg-popover text-popover-foreground shadow-md ring-1 ring-foreground/10 duration-100 data-[align-trigger=true]:animate-none data-[side=bottom]:slide-in-from-top-2 data-[side=inline-end]:slide-in-from-start-2 data-[side=inline-start]:slide-in-from-end-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95",
						className,
					)}
					{...props}>
					<SelectScrollUpButton />
					<SelectPrimitive.List data-slot="select-list" className="scroll-my-1 p-1">
						{context.loading ? <CollectionLoading slot="select-loading" label={loadingLabel ?? context.labels.loading} /> : null}
						{children}
					</SelectPrimitive.List>
					<SelectScrollDownButton />
				</SelectPrimitive.Popup>
			</SelectPrimitive.Positioner>
		</SelectPrimitive.Portal>
	);
});

// ── Group / Label ───────────────────────────────────────────────────────────

/** A labelled group of options. */
export const SelectGroup = React.forwardRef<HTMLDivElement, SelectPrimitive.Group.Props>(function SelectGroup({ className, ...props }, ref): React.JSX.Element {
	return <SelectPrimitive.Group ref={ref} data-slot="select-group" className={cn("scroll-my-1 p-1", className)} {...props} />;
});

/** The visible name of a `SelectGroup`. */
export const SelectLabel = React.forwardRef<HTMLDivElement, SelectPrimitive.GroupLabel.Props>(function SelectLabel({ className, ...props }, ref): React.JSX.Element {
	return <SelectPrimitive.GroupLabel ref={ref} data-slot="select-label" className={cn("px-2 py-1.5 text-xs text-muted-foreground", className)} {...props} />;
});

// ── Item ────────────────────────────────────────────────────────────────────

export interface SelectItemProps extends SelectPrimitive.Item.Props {
	/** Optional secondary line under the label (feature 10). */
	readonly description?: string;
	/** Destructive items (e.g. "Delete") keep a red tint even when highlighted (feature 9). */
	readonly variant?: "default" | "destructive";
}

function resolveSelectItemExtraClassName(className: SelectItemProps["className"]): string | undefined {
	const parsed = z.string().safeParse(className);
	return parsed.success ? parsed.data : undefined;
}

function buildSelectItemClasses(state: CollectionItemActiveState, size: SelectSize, variant: "default" | "destructive", className?: string): string {
	return cn(
		"relative flex w-full cursor-default items-center gap-2 rounded-sm text-sm outline-hidden select-none data-[variant=destructive]:text-destructive data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
		resolveCollectionItemActiveClasses(state, variant),
		resolveCollectionItemDensityClasses(size),
		className,
	);
}

/**
 * A single option row. `React.memo` (rule 16, improvement 13): select popups
 * re-render on open/highlight, and memoizing keeps unrelated rows from
 * re-rendering when only the highlighted/selected one changes.
 */
export const SelectItem = React.memo(
	React.forwardRef<HTMLDivElement, SelectItemProps>(function SelectItem({ className, children, description, variant = "default", ...props }, ref): React.JSX.Element {
		const context = useSelectContext();
		const resolveItemClassName = useCallback(
			(state: CollectionItemActiveState): string => buildSelectItemClasses(state, context.size, variant, resolveSelectItemExtraClassName(className)),
			[className, context.size, variant],
		);
		return (
			<SelectPrimitive.Item ref={ref} data-slot="select-item" data-variant={variant} className={resolveItemClassName} {...props}>
				<SelectPrimitive.ItemText className="min-w-0 flex-1 truncate">
					<CollectionItemLabel description={description}>{children}</CollectionItemLabel>
				</SelectPrimitive.ItemText>
				<SelectPrimitive.ItemIndicator render={SELECT_ITEM_INDICATOR}>
					<CheckIcon className="pointer-events-none" />
				</SelectPrimitive.ItemIndicator>
			</SelectPrimitive.Item>
		);
	}),
);

// ── Separator ───────────────────────────────────────────────────────────────

/** A divider between groups of options. */
export const SelectSeparator = React.forwardRef<HTMLDivElement, SelectPrimitive.Separator.Props>(function SelectSeparator({ className, ...props }, ref): React.JSX.Element {
	return <SelectPrimitive.Separator ref={ref} data-slot="select-separator" className={cn("-mx-1 my-1 h-px bg-border", className)} {...props} />;
});

// ── Scroll buttons (improvement 15) ─────────────────────────────────────────

/** Scrolls a long list up while hovered. */
export const SelectScrollUpButton = React.forwardRef<HTMLDivElement, React.ComponentProps<typeof SelectPrimitive.ScrollUpArrow>>(function SelectScrollUpButton(
	{ className, ...props },
	ref,
): React.JSX.Element {
	return (
		<SelectPrimitive.ScrollUpArrow
			ref={ref}
			data-slot="select-scroll-up-button"
			className={cn("top-0 z-10 flex w-full cursor-default items-center justify-center bg-popover py-1 [&_svg:not([class*='size-'])]:size-4", className)}
			{...props}>
			<ChevronUpIcon />
		</SelectPrimitive.ScrollUpArrow>
	);
});

/** Scrolls a long list down while hovered. */
export const SelectScrollDownButton = React.forwardRef<HTMLDivElement, React.ComponentProps<typeof SelectPrimitive.ScrollDownArrow>>(function SelectScrollDownButton(
	{ className, ...props },
	ref,
): React.JSX.Element {
	return (
		<SelectPrimitive.ScrollDownArrow
			ref={ref}
			data-slot="select-scroll-down-button"
			className={cn("bottom-0 z-10 flex w-full cursor-default items-center justify-center bg-popover py-1 [&_svg:not([class*='size-'])]:size-4", className)}
			{...props}>
			<ChevronDownIcon />
		</SelectPrimitive.ScrollDownArrow>
	);
});

// ── Arrow (feature 13) ──────────────────────────────────────────────────────

/** An arrow on the popup pointing at the trigger. Optional. */
export const SelectArrow = React.forwardRef<HTMLDivElement, SelectPrimitive.Arrow.Props>(function SelectArrow({ className, ...props }, ref): React.JSX.Element {
	return <SelectPrimitive.Arrow ref={ref} data-slot="select-arrow" className={cn("fill-popover", className)} {...props} />;
});

// ── Empty (feature 2) ───────────────────────────────────────────────────────

export interface SelectEmptyProps extends React.ComponentPropsWithoutRef<"div"> {
	/** The empty message — defaults to the Root's `labels.empty`. */
	readonly text?: string;
	/** Optional CTA for zero-option flows (feature 2). */
	readonly actionLabel?: string;
	/** Fired when the CTA is clicked. The smart component owns the outcome (rule 9/10). */
	readonly onAction?: () => void;
}

/** Shown in the popup while there are no options. */
export const SelectEmpty = React.forwardRef<HTMLDivElement, SelectEmptyProps>(function SelectEmpty(
	{ className, text, actionLabel, onAction, ...props },
	ref,
): React.JSX.Element {
	const labels = useSelectLabels();
	const hasAction = actionLabel !== undefined && onAction !== undefined;
	return (
		<div
			ref={ref}
			data-slot="select-empty"
			className={cn("flex w-full flex-col items-center gap-1.5 px-2 py-2 text-center text-sm text-muted-foreground", className)}
			{...props}>
			<span>{text ?? labels.empty}</span>
			{hasAction ? <CollectionEmptyAction slot="select-empty-action" label={actionLabel} onAction={onAction} /> : null}
		</div>
	);
});
