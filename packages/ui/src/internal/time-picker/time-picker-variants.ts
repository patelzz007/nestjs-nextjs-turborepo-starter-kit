// The time picker's state variants (plan F-09: split from components/time-picker.tsx).
//
// **Design:** Single Responsibility — styling by field state only; each part picks its variant by the shared
// `FieldState`, so a new state is one row here (Open/Closed).

import { cva } from "class-variance-authority";

/* `normal-case` and `tracking-normal`: the trigger reads as a field, not an action. */
export const timePickerTriggerVariants = cva("justify-between font-normal tracking-normal normal-case tabular-nums data-placeholder:text-muted-foreground", {
	variants: {
		state: {
			default: "",
			loading: "cursor-progress",
			disabled: "cursor-not-allowed",
			error: "border-destructive",
		},
	},
	defaultVariants: { state: "default" },
});

export const timePickerInputVariants = cva("", {
	variants: {
		state: {
			default: "",
			loading: "cursor-progress opacity-80",
			disabled: "cursor-not-allowed opacity-50",
			error: "border-destructive",
		},
	},
	defaultVariants: { state: "default" },
});

export const timePickerPanelVariants = cva("flex w-fit flex-col", {
	variants: {
		state: {
			default: "",
			loading: "cursor-progress opacity-80",
			disabled: "opacity-50",
			error: "rounded-md ring-1 ring-destructive",
		},
	},
	defaultVariants: { state: "default" },
});
