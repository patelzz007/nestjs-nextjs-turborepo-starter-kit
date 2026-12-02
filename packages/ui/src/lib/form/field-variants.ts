import { cva } from "class-variance-authority";
import { z } from "zod";

/** Shared CVA `state` variants for text inputs, textareas, and similar controls. */
export const fieldStateVariants: { readonly state: Record<string, string> } = {
	state: {
		default: "",
		loading: "pointer-events-none opacity-60",
		disabled: "pointer-events-none cursor-not-allowed opacity-50",
		error:
			"border-destructive ring-3 ring-destructive/20 dark:border-destructive/50 dark:ring-destructive/40 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40",
	},
};

const inputBaseClasses =
	"w-full min-w-0 rounded-md border border-input bg-transparent shadow-xs transition-[color,box-shadow] outline-none file:inline-flex file:border-0 file:bg-transparent file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30";

export const inputVariants = cva(inputBaseClasses, {
	variants: {
		/** The field's look; one shared treatment for every text-like input. */
		variant: {
			default: "",
		},
		/** The field's height and text size: `sm`, `default` or `lg`. */
		size: {
			default: "h-9 px-2.5 py-1 text-base file:h-7 file:text-sm md:text-sm",
			sm: "h-8 px-2 text-sm file:h-6 file:text-xs",
			lg: "h-10 px-3 py-2 text-base file:h-8 md:text-sm",
		},
		/** The field's visual state. Computed from `disabled`, `loading` and `aria-invalid`; leave it unset. */
		state: fieldStateVariants.state,
	},
	defaultVariants: {
		variant: "default",
		size: "default",
		state: "default",
	},
});

export const textareaVariants = cva(
	"flex field-sizing-content min-h-16 w-full rounded-md border border-input bg-transparent px-2.5 py-2 text-base shadow-xs transition-[color,box-shadow] outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30",
	{
		variants: {
			/** The field's look; one shared treatment for every text field. */
			variant: {
				default: "",
			},
			/** The field's text size and padding: `sm`, `default` or `lg`. */
			size: {
				default: "min-h-16 text-base md:text-sm",
				sm: "min-h-12 text-sm",
				lg: "min-h-24 text-base md:text-sm",
			},
			/** The visual state. Computed from `disabled`, `loading` and `aria-invalid`; leave it unset. */
			state: fieldStateVariants.state,
		},
		defaultVariants: {
			variant: "default",
			size: "default",
			state: "default",
		},
	},
);

/**
 * A floating-label field (`FloatingLabelFrame`): the label rests inside the empty box, and rises onto the top
 * border once the field has focus or a value. The outline is a `fieldset` whose `legend` (an invisible copy of
 * the label) opens a gap in the top border exactly as wide as the raised label, so the label sits on the line
 * over any surface — a page, a card, a dialog — with no fill to match.
 *
 * `floating-label-raised:` (styles/globals.css) is the field holding focus or a value. The frame carries the
 * field's state; the control inside draws no border, ring or fill of its own (`floatingLabelControlClasses`).
 */
export const floatingLabelFrameVariants = cva("group/floating-label-field relative flex w-full min-w-0 flex-col rounded-md dark:bg-input/30", {
	variants: {
		/** The field's visual state, as the control's `state`. An error recolours the outline and the label. */
		state: {
			default: "",
			loading: "pointer-events-none opacity-60",
			disabled: "pointer-events-none cursor-not-allowed opacity-50",
			error: "",
		},
	},
	defaultVariants: {
		state: "default",
	},
});

/**
 * The outline. It reaches half a raised label's height above the box (`-top-1.5`, half the legend's `h-3`), so
 * the border runs through the raised label's middle. Focus thickens it to 2px and trims the padding by the
 * extra pixel, so the gap stays exactly under the label.
 */
export const floatingLabelOutlineVariants = cva(
	"pointer-events-none absolute inset-x-0 -top-1.5 bottom-0 m-0 min-w-0 rounded-md border border-input px-2 shadow-xs transition-colors group-focus-within/floating-label-field:border-2 group-focus-within/floating-label-field:border-ring group-focus-within/floating-label-field:px-1.75 group-has-[[aria-invalid=true]]/floating-label-field:border-destructive",
	{
		variants: {
			state: {
				default: "",
				loading: "",
				disabled: "",
				error: "border-destructive group-focus-within/floating-label-field:border-destructive",
			},
		},
		defaultVariants: {
			state: "default",
		},
	},
);

/** The gap in the outline: an invisible copy of the raised label, as wide as it once raised and closed while the label rests. */
export const floatingLabelLegendClasses =
	"invisible float-none block h-3 w-auto max-w-0 overflow-hidden p-0 text-xs whitespace-nowrap transition-[max-width] floating-label-raised:max-w-full";

/** The gap's text, padded like the label so the line stops a little short of it on both sides. */
export const floatingLabelLegendTextClasses = "inline-block px-1";

/**
 * The label: in the box at the control's text size while the field is empty and unfocused, raised onto the
 * outline at `text-xs` otherwise. It never takes the pointer, so a click on it lands on the control.
 */
export const floatingLabelTextVariants = cva(
	"pointer-events-none absolute inset-x-2.25 truncate px-1 text-muted-foreground transition-[top,translate,font-size,color] group-focus-within/floating-label-field:text-ring group-has-[[aria-invalid=true]]/floating-label-field:text-destructive floating-label-raised:top-0 floating-label-raised:-translate-y-1/2 floating-label-raised:text-xs",
	{
		variants: {
			/** Matches the control's text size, so the resting label reads as the text the field will hold. */
			size: {
				default: "text-base md:text-sm md:floating-label-raised:text-xs",
				sm: "text-sm",
				lg: "text-base md:text-sm md:floating-label-raised:text-xs",
			},
			/** A single line centres the resting label; several lines rest it on the first line. */
			multiline: {
				false: "top-1/2 -translate-y-1/2",
				true: "top-2",
			},
			state: {
				default: "",
				loading: "",
				disabled: "",
				error: "text-destructive group-focus-within/floating-label-field:text-destructive",
			},
		},
		defaultVariants: {
			size: "default",
			multiline: false,
			state: "default",
		},
	},
);

/**
 * The control inside a floating-label frame: no border, ring or fill of its own (the frame draws them), its text
 * lined up under the resting label, and its placeholder shown only while it has focus — at rest the label is
 * in its place. It fills the frame, so a height given to the frame (`className="h-11"`) is the control's.
 */
export const floatingLabelControlClasses =
	"grow border-0 bg-transparent px-3.25 shadow-none ring-0 placeholder:text-transparent focus:placeholder:text-muted-foreground focus-visible:ring-0 aria-invalid:ring-0 dark:bg-transparent";

/**
 * A trigger button inside a floating-label frame (a select's, a date picker's): no border, ring or fill of its
 * own, filling the frame, its text lined up under the resting label. While the label rests, the trigger's text
 * (`floatingLabelRestingHiddenClasses`) is hidden: the label is in its place.
 */
export const floatingLabelTriggerClasses =
	"w-full grow border-0 bg-transparent ps-3.25 shadow-none ring-0 focus-visible:ring-0 aria-invalid:ring-0 dark:bg-transparent dark:hover:bg-transparent";

/**
 * An `InputGroup` inside a floating-label frame: its control's placeholder shows only while it has focus, and its
 * text lines up under the resting label (a leading addon keeps the label raised, and the control's own inset).
 */
export const floatingLabelInputGroupClasses =
	"grow *:data-[slot=input-group-addon]:data-[align=inline-start]:ps-3.25 *:data-[slot=input-group-control]:ps-3.25 *:data-[slot=input-group-control]:placeholder:text-transparent *:data-[slot=input-group-control]:focus:placeholder:text-muted-foreground";

/** Hides a trigger's value text (its placeholder) while the floating label rests where that text would be. */
export const floatingLabelRestingHiddenClasses = "floating-label-resting:invisible";

/** The same for a select trigger, whose text is its `SelectValue` child. */
export const floatingLabelSelectValueRestingClasses = "*:data-[slot=select-value]:floating-label-resting:invisible";

/**
 * A floating label needs the browser's `:placeholder-shown` to tell an empty field from a filled one, and a
 * control has that state only with a placeholder. A control given no placeholder gets this blank one.
 */
export const FLOATING_LABEL_BLANK_PLACEHOLDER = " ";

/**
 * The checkbox's box: solid primary with a tick while checked, solid primary with a dash while part-checked
 * (`data-indeterminate`), outlined while unchecked, and tinted with a lock while locked (`data-locked`, kept on by policy).
 */
export const checkboxVariants = cva(
	"peer relative flex shrink-0 items-center justify-center rounded-[var(--radius-sm)] border border-input shadow-xs transition-shadow outline-none group-has-disabled/field:opacity-50 after:absolute after:-inset-x-3 after:-inset-y-2 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 data-indeterminate:border-primary data-indeterminate:bg-primary data-indeterminate:text-primary-foreground data-locked:cursor-not-allowed dark:bg-input/30 dark:data-indeterminate:bg-primary data-checked:border-primary data-checked:bg-primary data-checked:text-primary-foreground data-locked:data-checked:border-transparent data-locked:data-checked:bg-primary/20 data-locked:data-checked:text-primary dark:data-checked:bg-primary dark:data-locked:data-checked:bg-primary/25",
	{
		variants: {
			/** The checkbox's look; one treatment today. */
			variant: {
				default: "",
			},
			/** Size of the box: `sm`, `default` or `lg`. */
			size: {
				default: "size-4",
				sm: "size-3.5",
				lg: "size-5",
			},
			/** The visual state. Computed from `disabled`, `loading` and `aria-invalid`; leave it unset. */
			state: fieldStateVariants.state,
		},
		defaultVariants: {
			variant: "default",
			size: "default",
			state: "default",
		},
	},
);

/**
 * The switch's track. Every state looks different, so "off" is never mistaken for "can't change": on is a
 * solid primary track, off a hollow outlined one, disabled a dashed grey one (still showing on or off), and
 * locked (`data-locked`, always on by policy) a tinted one. A caller's `data-checked:bg-*` recolours the
 * whole track: the checked border is transparent.
 */
export const switchVariants = cva(
	"peer group/switch relative inline-flex shrink-0 items-center rounded-full border-2 px-(--switch-thumb-inset) transition-colors outline-none after:absolute after:-inset-x-3 after:-inset-y-2 focus-visible:ring-3 focus-visible:ring-ring/50 data-checked:border-transparent data-checked:bg-primary aria-invalid:data-checked:border-destructive data-unchecked:border-muted-foreground data-unchecked:bg-transparent aria-invalid:data-unchecked:border-destructive data-disabled:cursor-not-allowed data-disabled:border-dashed data-locked:data-disabled:border-solid data-disabled:data-checked:border-muted-foreground/50 data-disabled:data-checked:bg-muted data-locked:data-disabled:data-checked:border-transparent data-locked:data-disabled:data-checked:bg-primary/30 data-disabled:data-unchecked:border-muted-foreground/50 data-disabled:data-unchecked:bg-muted",
	{
		variants: {
			/** The switch's look; one treatment today. */
			variant: {
				default: "",
			},
			/** Size of the switch: `sm` or `default`. */
			size: {
				default: "h-[var(--switch-height)] w-[var(--switch-width)]",
				sm: "h-[var(--switch-height-sm)] w-[var(--switch-width-sm)]",
			},
			/** The visual state. Computed from `disabled`, `loading` and `aria-invalid`; leave it unset. */
			state: {
				default: "",
				loading: "pointer-events-none opacity-60",
				disabled: "pointer-events-none",
				error: "ring-3 ring-destructive/20 dark:ring-destructive/40",
			},
		},
		defaultVariants: {
			variant: "default",
			size: "default",
			state: "default",
		},
	},
);

const selectTriggerBaseClasses =
	"group/select-trigger flex items-center justify-between gap-1.5 rounded-md border border-input bg-transparent px-2.5 text-sm whitespace-nowrap shadow-xs transition-[color,box-shadow] outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30 dark:hover:bg-input/50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4";

export const selectTriggerVariants = cva(selectTriggerBaseClasses, {
	variants: {
		variant: {
			default: "",
		},
		size: {
			sm: "h-8",
			default: "h-9",
			lg: "h-10",
		},
		state: fieldStateVariants.state,
	},
	defaultVariants: {
		variant: "default",
		size: "default",
		state: "default",
	},
});

export const comboboxInputGroupVariants = cva("w-auto", {
	variants: {
		variant: {
			default: "",
		},
		size: {
			sm: "h-8",
			default: "h-9",
			lg: "h-10",
		},
		state: fieldStateVariants.state,
	},
	defaultVariants: {
		variant: "default",
		size: "default",
		state: "default",
	},
});

export const sliderVariants = cva("data-horizontal:w-full data-vertical:h-full", {
	variants: {
		/** The slider's look; one treatment today. */
		variant: {
			default: "",
		},
		/** Size of the track and thumbs: `sm`, `default` or `lg`. */
		size: {
			default: "",
			sm: "[&_[data-slot=slider-thumb]]:size-3 data-horizontal:[&_[data-slot=slider-track]]:h-1 data-vertical:[&_[data-slot=slider-track]]:w-1",
			lg: "[&_[data-slot=slider-thumb]]:size-5 data-horizontal:[&_[data-slot=slider-track]]:h-2 data-vertical:[&_[data-slot=slider-track]]:w-2",
		},
		/** The visual state. Computed from `disabled`, `loading` and `aria-invalid`; leave it unset. */
		state: {
			default: "",
			loading: "pointer-events-none opacity-60",
			disabled: "pointer-events-none opacity-50",
			error: "rounded-md ring-2 ring-destructive/30",
		},
	},
	defaultVariants: {
		variant: "default",
		size: "default",
		state: "default",
	},
});

/** Shared list-row density for Select, Combobox, and menu surfaces. */
export const listItemSizeSchema = z.enum(["sm", "default", "lg"]);

export type ListItemSize = z.output<typeof listItemSizeSchema>;

export const collectionItemDensityVariants = cva("", {
	variants: {
		size: {
			sm: "min-h-8 py-1.5 ps-2 pe-8",
			default: "min-h-9 py-2 ps-2.5 pe-8",
			lg: "min-h-10 py-2.5 ps-3 pe-8",
		},
	},
	defaultVariants: {
		size: "default",
	},
});

/** Density classes for Select / Combobox option rows. */
export function resolveCollectionItemDensityClasses(size: ListItemSize): string {
	return collectionItemDensityVariants({ size });
}

/** Density classes for standard menu / command rows. */
export const menuItemDensityClasses = "min-h-9 px-2.5 py-2";

/** Density classes for menu rows with a trailing check indicator. */
export const menuItemIndicatorDensityClasses = "min-h-9 py-2 ps-2.5 pe-8";

/** Density classes for menu rows with a leading check indicator (menubar). */
export const menuItemLeadingIndicatorDensityClasses = "min-h-9 py-2 ps-8 pe-2.5";

/**
 * The selected row of a collection (Select, Combobox): a solid inverted pill, so the chosen value reads at
 * a glance — like the active nav row.
 */
export const collectionItemActiveSurfaceClasses = "bg-invert text-invert-foreground [&_svg]:text-invert-foreground [&_.text-muted-foreground]:text-invert-foreground/80";

/** The selected row while the pointer or keyboard is on it: the same pill, a shade softer, so it still answers. */
export const collectionItemSelectedHighlightedSurfaceClasses =
	"bg-invert/90 text-invert-foreground [&_svg]:text-invert-foreground [&_.text-muted-foreground]:text-invert-foreground/80";

/**
 * An unselected row under the pointer or keyboard: a quiet wash of the text colour (about gray-200 on a light
 * popover, one step lighter than a dark one), never the selected pill — so the value and the hover never look alike.
 */
export const collectionItemHighlightSurfaceClasses = "bg-foreground/10 text-foreground";

/** Active surface for destructive collection rows. */
export const collectionItemDestructiveActiveSurfaceClasses = "bg-destructive/10 text-destructive";

/**
 * Active surface colors for focused / checked menu rows. Secondary text inside the row (a description line in
 * `text-muted-foreground`) is re-coloured too: muted grey on the inverted pill would fail contrast.
 */
export const menuItemActiveSurfaceClasses = "bg-invert text-invert-foreground [&_svg]:text-invert-foreground [&_.text-muted-foreground]:text-invert-foreground/80";

/**
 * The soft alternative for menus whose rows already carry their own emphasis (a checked choice, a coloured
 * icon): a quiet wash of the text colour that leaves the row's colours alone — the highlight never reads as a
 * selection (`highlight="soft"` on the dropdown items).
 */
export const menuItemSoftActiveSurfaceClasses = "bg-foreground/8";

/** How a highlighted menu row shows it: the solid inverted pill (default), or a soft wash. */
export type MenuItemHighlight = "solid" | "soft";

/** Active surface for destructive menu rows. */
export const menuItemDestructiveActiveSurfaceClasses = "bg-destructive/10 text-destructive";

export interface CollectionItemActiveState {
	readonly selected: boolean;
	readonly highlighted: boolean;
}

export interface MenuItemActiveState {
	readonly highlighted: boolean;
	readonly checked?: boolean | undefined;
}

/**
 * The surface of a select/combobox row: the solid pill marks the selected value only; a row the pointer or
 * keyboard is on gets a soft highlight, so hovering never makes another row look selected.
 */
export function resolveCollectionItemActiveClasses(state: CollectionItemActiveState, variant: "default" | "destructive" = "default"): string {
	if (!state.selected && !state.highlighted) {
		return "";
	}
	if (variant === "destructive") {
		return collectionItemDestructiveActiveSurfaceClasses;
	}
	if (!state.selected) {
		return collectionItemHighlightSurfaceClasses;
	}
	return state.highlighted ? collectionItemSelectedHighlightedSurfaceClasses : collectionItemActiveSurfaceClasses;
}

/** Applies the active surface when a menu row is keyboard-highlighted (checked rows use the indicator only). */
export function resolveMenuItemActiveClasses(state: MenuItemActiveState, variant: "default" | "destructive" = "default", highlight: MenuItemHighlight = "solid"): string {
	if (!state.highlighted) {
		return "";
	}
	if (variant === "destructive") {
		return menuItemDestructiveActiveSurfaceClasses;
	}
	return highlight === "soft" ? menuItemSoftActiveSurfaceClasses : menuItemActiveSurfaceClasses;
}

/** Open submenu trigger state in menus. */
export const menuItemOpenClasses =
	"data-popup-open:bg-invert data-popup-open:text-invert-foreground data-popup-open:**:text-invert-foreground data-open:bg-invert data-open:text-invert-foreground data-open:**:text-invert-foreground";
