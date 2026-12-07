"use client";

// The signature pad root (plan F-09: split from components/signature-pad.tsx). Its state is in
// `use-signature-pad-root.ts`; this file applies the prop defaults and provides the two contexts.
//
// **Design:** composition over a 165-line function — state (`useSignaturePadState`), the imperative handle
// (`useApiHandle`) and the parts' configuration (`configOf`) are separate; the parts depend only on the contexts.

import { useUiKitLabels } from "@workspace/ui/components/ui-kit-labels-provider";
import { cn } from "@workspace/ui/lib/core/utils";
import type { UiKitLabelsOverride } from "@workspace/ui/lib/labels/ui-kit-labels";
import * as React from "react";

import { SignaturePadConfigContext, SignaturePadContext, type SignaturePadApi, type SignaturePadConfig } from "./signature-pad-context";
import type { SignaturePadFormat, SignaturePadLabels, SignaturePadPointerType, SignaturePadSizing, SignaturePadStroke } from "./signature-pad-types";
import { useApiHandle, useSignaturePadState, type SignaturePadState } from "./use-signature-pad-root";

const DEFAULT_MIN_WIDTH = 0.8;
const DEFAULT_MAX_WIDTH = 3.2;
const DEFAULT_SMOOTHING = 0.5;

export interface SignaturePadProps extends Omit<React.ComponentPropsWithoutRef<"div">, "defaultValue" | "onChange"> {
	/** Strokes are compared by content, so a copy of the same value keeps undo; a different value from outside clears it. */
	readonly value?: SignaturePadStroke[] | undefined;
	/** Initial strokes when uncontrolled. */
	readonly defaultValue?: SignaturePadStroke[] | undefined;
	/** Fires once per finished stroke, and on clear, undo and redo. Never per pointer move. */
	readonly onValueChange?: ((value: SignaturePadStroke[]) => void) | undefined;
	/** Fires when a stroke begins, with the pointer that drew it. */
	readonly onStrokeStart?: ((details: { readonly pointerType: SignaturePadPointerType }) => void) | undefined;
	/** Fires with each finished stroke. */
	readonly onStrokeEnd?: ((stroke: SignaturePadStroke) => void) | undefined;
	/** The pad's API, for code outside the tree (a form library, a toolbar elsewhere). */
	readonly apiRef?: React.Ref<SignaturePadApi> | undefined;
	/** Any CSS colour, recorded on each stroke. Unset, the ink follows the area's text colour, so it tracks the theme. */
	readonly color?: string | undefined;
	/** Ink diameter range in CSS pixels. Equal values draw a constant line. */
	readonly minWidth?: number | undefined;
	/** Thickest ink, in CSS pixels. */
	readonly maxWidth?: number | undefined;
	/** 0 is raw input; higher trades a little lag for smoother curves. */
	readonly smoothing?: number | undefined;
	/** Width source. `auto` uses pen pressure for a stylus and drawing speed otherwise. */
	readonly sizing?: SignaturePadSizing | undefined;
	/** Accept only these pointers, e.g. `["pen"]` to ignore a resting palm. */
	readonly pointerTypes?: readonly SignaturePadPointerType[] | undefined;
	/** Stops input, dims the pad and removes it from the tab order. */
	readonly disabled?: boolean | undefined;
	/** Stops input, keeps the ink at full strength and removes the pad from the tab order. */
	readonly readOnly?: boolean | undefined;
	/** Submits the signature with a native form under this name. */
	readonly name?: string | undefined;
	/** Associates the field with a form elsewhere in the page. */
	readonly form?: string | undefined;
	/** Fails native form validation while the pad is empty. */
	readonly required?: boolean | undefined;
	/** What the form field carries. `png` and `jpeg` rasterize on every stroke; `svg` is a string build. */
	readonly format?: SignaturePadFormat | undefined;
	/** Per-usage overrides of the `signaturePad` copy from `UiKitLabelsProvider`. */
	readonly labels?: UiKitLabelsOverride<"signaturePad"> | undefined;
}

/** The settings a pad's props carry, defaults applied. */
type PadSettings = Pick<SignaturePadConfig, "color" | "minWidth" | "maxWidth" | "smoothing" | "sizing" | "pointerTypes" | "name" | "form" | "required" | "format">;

/** The parts' configuration: the settings (widths clamped), depths, copy, and the root's internal actions. */
function configOf(
	settings: PadSettings,
	state: SignaturePadState,
	labels: SignaturePadLabels,
	events: Pick<SignaturePadProps, "onStrokeStart" | "onStrokeEnd">,
	interactive: boolean,
): SignaturePadConfig {
	return {
		...settings,
		maxWidth: Math.max(settings.minWidth, settings.maxWidth),
		smoothing: Math.min(Math.max(settings.smoothing, 0), 1),
		interactive,
		undoDepth: state.undoDepth,
		redoDepth: state.redoDepth,
		labels,
		setArea: state.setArea,
		setDrawing: state.setDrawing,
		commitStroke: (stroke): void => {
			state.appendStroke(stroke);
			events.onStrokeEnd?.(stroke);
		},
		resetToDefault: state.resetToDefault,
		onStrokeStart: events.onStrokeStart,
	};
}

/**
 * A signature field: pressure- and velocity-weighted ink from mouse, touch or
 * stylus, undo / redo (also ⌘Z / ⌘⇧Z / ⌘Y on the area), native form
 * submission and PNG / JPEG / SVG / JSON export. Controlled (`value` +
 * `onValueChange`) or uncontrolled (`defaultValue`).
 */
export const SignaturePad = React.forwardRef<HTMLDivElement, SignaturePadProps>(function SignaturePad(
	{
		value,
		defaultValue,
		onValueChange,
		onStrokeStart,
		onStrokeEnd,
		apiRef,
		color,
		minWidth = DEFAULT_MIN_WIDTH,
		maxWidth = DEFAULT_MAX_WIDTH,
		smoothing = DEFAULT_SMOOTHING,
		sizing = "auto",
		pointerTypes,
		disabled = false,
		readOnly = false,
		name,
		form,
		required = false,
		format = "svg",
		labels: labelsOverride,
		className,
		children,
		...props
	},
	ref,
): React.JSX.Element {
	const labels = useUiKitLabels("signaturePad", labelsOverride);
	const state = useSignaturePadState({ value, defaultValue, onValueChange, disabled, readOnly });
	const { api } = state;
	useApiHandle(apiRef, api, state.handleKey);
	const settings: PadSettings = { color, minWidth, maxWidth, smoothing, sizing, pointerTypes, name, form, required, format };
	const config = configOf(settings, state, labels, { onStrokeStart, onStrokeEnd }, !disabled && !readOnly);

	return (
		<SignaturePadContext.Provider value={api}>
			<SignaturePadConfigContext.Provider value={config}>
				<div
					ref={ref}
					data-slot="signature-pad"
					data-empty={api.isEmpty ? true : undefined}
					data-drawing={api.isDrawing ? true : undefined}
					data-disabled={disabled ? true : undefined}
					data-readonly={readOnly ? true : undefined}
					className={cn("flex w-full flex-col gap-2", className)}
					{...props}>
					{children}
				</div>
			</SignaturePadConfigContext.Provider>
		</SignaturePadContext.Provider>
	);
});
