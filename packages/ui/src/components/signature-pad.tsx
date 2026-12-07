"use client";

// Ported from ReUI (https://reui.io/r/base-vega/signature-pad.json). Part names,
// props, `data-slot` / `data-*` attributes, the stroke model, export helpers and
// the `useSignaturePad` API match ReUI, so its docs and examples apply, with
// these deliberate deviations:
// - Every part forwards its ref (`SignaturePadArea` to the drawing surface).
// - Default copy (the area's name, its spoken status, the placeholder, the
//   controls' names, the preview's name) comes from the `signaturePad` family
//   of `UiKitLabels`; `labels` on `SignaturePad` overrides single strings.
// - Ink is a token: on screen it follows `currentColor` (the area's
//   `text-foreground`), and the pad's own exports default to the area's
//   computed colour — and, for JPEG, the computed `--background` — instead of
//   hex literals. The standalone helpers (`signaturePadToSVG`, …) fall back to
//   `currentColor` / the `CanvasText` and `Canvas` system colours; pass
//   `color` / `background` for paper.
// - `SignaturePadArea` takes a CVA `state` (disabled / invalid via
//   `aria-invalid`), resolved with `resolveFieldState`, beside its `variant`.
// - As in reui, the area is a focusable `role="application"` that owns its
//   undo / redo shortcuts (⌘Z, ⌘⇧Z, ⌘Y). Keydowns from the pinned controls
//   bubble to it, so one handler serves both; `api.focus()` focuses the area.
//   jsx-a11y classifies `application` as non-interactive, so this file is the
//   repo's one approved lint exception (`approvedRuleExceptions` in
//   packages/oxlint-config/react-internal.js) — do not copy the pattern.
//   A form error is spoken through `aria-invalid` and `aria-describedby`.
//   The long-press callout is blocked in CSS (`touch-none`, `select-none`,
//   `-webkit-touch-callout:none`), so no context-menu handler is needed.
// - Runtime checks use zod and named constants (pointer types, the coalesced
//   events probe), per the kit's rules; behaviour is unchanged.
//
// Plan F-09 split the 1,554-line file by concern into `src/internal/signature-pad/`: types, geometry, export, the
// two contexts, the root and its state hooks, the ink model, the area's hooks and layers, and the overlays and
// controls. Only the drawing area stays here, because it is the element the approved exception covers; every export
// below is unchanged.
//
// **Design:** a façade module (one stable import) over single-responsibility parts; the area is a thin view over its
// hooks (`use-signature-pad-area.ts`).

import { mergeRefs } from "@workspace/ui/lib/core/merge-refs";
import { cn } from "@workspace/ui/lib/core/utils";
import { resolveFieldState } from "@workspace/ui/lib/form/field-state";
import { cva, type VariantProps } from "class-variance-authority";
import * as React from "react";

import { AreaField, AreaInk } from "../internal/signature-pad/signature-pad-area-layers";
import { useSignaturePad, useSignaturePadConfig } from "../internal/signature-pad/signature-pad-context";
import { useAreaFormField, useAreaLatest, useAreaPointer, useAreaShortcuts } from "../internal/signature-pad/use-signature-pad-area";

export type {
	SignaturePadExportOptions,
	SignaturePadFormat,
	SignaturePadLabels,
	SignaturePadPoint,
	SignaturePadPointerType,
	SignaturePadRasterType,
	SignaturePadSizing,
	SignaturePadStroke,
} from "../internal/signature-pad/signature-pad-types";
export { getSignaturePadBounds, getSignaturePadStrokePath, type SignaturePadBounds } from "../internal/signature-pad/signature-pad-geometry";
export { serializeSignaturePad, signaturePadToBlob, signaturePadToDataURL, signaturePadToSVG } from "../internal/signature-pad/signature-pad-export";
export { useSignaturePad, type SignaturePadApi } from "../internal/signature-pad/signature-pad-context";
export { SignaturePad, type SignaturePadProps } from "../internal/signature-pad/signature-pad-root";
export {
	SignaturePadClear,
	SignaturePadControls,
	SignaturePadGuide,
	SignaturePadPlaceholder,
	SignaturePadPreview,
	SignaturePadRedo,
	SignaturePadSave,
	SignaturePadUndo,
	type SignaturePadControlProps,
	type SignaturePadControlsPosition,
	type SignaturePadControlsProps,
	type SignaturePadPreviewProps,
	type SignaturePadSaveProps,
} from "../internal/signature-pad/signature-pad-parts";

/* Radius, focus and invalid rings follow the textarea, so the pad reads as the
   same kind of control. A div never matches `:disabled`, so the disabled and
   invalid looks are the `state` axis. */
export const signaturePadAreaVariants = cva(
	"relative h-40 w-full cursor-crosshair touch-none overflow-hidden rounded-md border text-foreground transition-[color,box-shadow] outline-none select-none [-webkit-touch-callout:none] focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 data-readonly:cursor-default motion-reduce:transition-none",
	{
		variants: {
			/** `muted` is a filled surface; `ghost` drops the chrome for a card or document that has its own. */
			variant: {
				default: "border-input bg-transparent shadow-xs dark:bg-input/30",
				muted: "border-border bg-muted/50",
				ghost: "border-transparent bg-transparent",
			},
			state: {
				default: "",
				loading: "cursor-wait opacity-70",
				disabled: "cursor-not-allowed opacity-50",
				error: "border-destructive ring-3 ring-destructive/20 dark:border-destructive/50 dark:ring-destructive/40",
			},
		},
		defaultVariants: {
			variant: "default",
			state: "default",
		},
	},
);

export interface SignaturePadAreaProps extends React.ComponentPropsWithoutRef<"div">, Omit<VariantProps<typeof signaturePadAreaVariants>, "state"> {}

/**
 * The drawing surface. Children are overlays (a guide, a placeholder, pinned
 * controls) and must be `pointer-events-none` unless they are controls: a
 * stroke only starts on the area itself, never on something inside it.
 */
export const SignaturePadArea = React.forwardRef<HTMLDivElement, SignaturePadAreaProps>(function SignaturePadArea(
	{
		variant = "default",
		className,
		children,
		onPointerDown,
		onPointerMove,
		onPointerUp,
		onPointerCancel,
		onLostPointerCapture,
		onKeyDown,
		"aria-describedby": describedBy,
		"aria-invalid": ariaInvalid,
		...props
	},
	ref,
): React.JSX.Element {
	const api = useSignaturePad();
	const config = useSignaturePadConfig("SignaturePadArea");
	const { labels } = config;
	const latestRef = useAreaLatest({ api, config, onPointerDown, onPointerMove, onPointerUp, onPointerCancel, onLostPointerCapture, onKeyDown });
	const { inputRef, handleInputFocus } = useAreaFormField(latestRef, api.strokes, config);
	const pointer = useAreaPointer(latestRef);
	const handleKeyDown = useAreaShortcuts(latestRef);
	const setArea = React.useCallback(
		(node: HTMLDivElement | null): void => {
			latestRef.current.config.setArea(node);
		},
		[latestRef],
	);
	const mergedRef = React.useMemo((): React.RefCallback<HTMLDivElement> => mergeRefs(setArea, ref), [setArea, ref]);
	const labelled = props["aria-label"] ?? props["aria-labelledby"];
	const statusId = React.useId();
	const state = resolveFieldState({ disabled: api.disabled, ariaInvalid });
	const status = api.isEmpty ? labels.empty : labels.signed;
	return (
		<div
			ref={mergedRef}
			role="application"
			aria-roledescription={labels.roleDescription}
			aria-label={labelled === undefined ? labels.area : undefined}
			aria-disabled={api.disabled ? true : undefined}
			aria-invalid={ariaInvalid}
			aria-describedby={describedBy === undefined ? statusId : `${describedBy} ${statusId}`}
			tabIndex={config.interactive ? 0 : -1}
			data-slot="signature-pad-area"
			data-variant={variant}
			data-empty={api.isEmpty ? true : undefined}
			data-drawing={api.isDrawing ? true : undefined}
			data-disabled={api.disabled ? true : undefined}
			data-readonly={api.readOnly ? true : undefined}
			data-invalid={state === "error" ? true : undefined}
			className={cn(signaturePadAreaVariants({ variant, state }), className)}
			{...props}
			onPointerDown={pointer.handlePointerDown}
			onPointerMove={pointer.handlePointerMove}
			onPointerUp={pointer.handlePointerUp}
			onPointerCancel={pointer.handlePointerCancel}
			onLostPointerCapture={pointer.handleLostPointerCapture}
			onKeyDown={handleKeyDown}>
			{children}
			{/* The ink is invisible to assistive tech, so its state is spoken here. */}
			<span id={statusId} className="sr-only">
				{api.readOnly ? labels.readOnlyStatus(status) : status}
			</span>
			<AreaInk strokes={api.strokes} color={config.color} pathRef={pointer.pathRef} />
			{config.name === undefined ? null : (
				<AreaField inputRef={inputRef} name={config.name} form={config.form} required={config.required} disabled={api.disabled} onFocus={handleInputFocus} />
			)}
		</div>
	);
});
