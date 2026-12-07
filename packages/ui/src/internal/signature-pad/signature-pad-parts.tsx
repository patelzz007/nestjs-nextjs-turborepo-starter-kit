"use client";

// The signature pad's overlays (guide, placeholder), pinned controls (clear, undo, redo, save) and the standalone
// preview (plan F-09: split from components/signature-pad.tsx).
//
// **Design:** small presentational parts over the two contexts (Single Responsibility); each control takes text as
// `children` or defaults to an icon (Open/Closed). A control that disables itself would strand keyboard focus on
// `<body>`, so each one hands focus to the area when its own action empties it.

import { Button } from "@workspace/ui/components/button";
import { useUiKitLabels } from "@workspace/ui/components/ui-kit-labels-provider";
import { cn } from "@workspace/ui/lib/core/utils";
import type { UiKitLabelsOverride } from "@workspace/ui/lib/labels/ui-kit-labels";
import { BrushCleaningIcon, Redo2Icon, SaveIcon, Undo2Icon } from "lucide-react";
import * as React from "react";

import { useSignaturePad, useSignaturePadConfig } from "./signature-pad-context";
import { DEFAULT_PREVIEW_PADDING, resolveFrame } from "./signature-pad-export";
import { getSignaturePadStrokePath, keyStrokes, type KeyedStroke } from "./signature-pad-geometry";
import type { SignaturePadExportOptions, SignaturePadFormat, SignaturePadStroke } from "./signature-pad-types";

export type SignaturePadControlsPosition = "top-start" | "top-end" | "bottom-start" | "bottom-end";

const CONTROLS_POSITION_CLASS: Readonly<Record<SignaturePadControlsPosition, string>> = {
	"top-start": "start-2 top-2",
	"top-end": "end-2 top-2",
	"bottom-start": "start-2 bottom-2",
	"bottom-end": "end-2 bottom-2",
};

export interface SignaturePadControlsProps extends React.ComponentPropsWithoutRef<"div"> {
	/** `"top-end"` */
	readonly position?: SignaturePadControlsPosition | undefined;
}

export type SignaturePadControlProps = React.ComponentPropsWithoutRef<typeof Button>;

type ButtonClickEvent = Parameters<NonNullable<SignaturePadControlProps["onClick"]>>[0];

export interface SignaturePadSaveProps extends SignaturePadControlProps {
	/** Output format. */
	readonly format?: SignaturePadFormat | undefined;
	/** Crop, padding, color, background and scale. */
	readonly options?: SignaturePadExportOptions | undefined;
	/** Receives the serialized signature. */
	readonly onSave?: ((value: string, strokes: SignaturePadStroke[]) => void) | undefined;
}

export interface SignaturePadPreviewProps extends Omit<React.ComponentPropsWithoutRef<"svg">, "color"> {
	/** Renders nothing when empty. */
	readonly strokes: SignaturePadStroke[];
	/** Space around the ink. */
	readonly padding?: number | undefined;
	/** Ink for strokes without their own color. */
	readonly color?: string | undefined;
	/** Per-usage overrides of the `signaturePad` copy (its accessible name is `preview`). */
	readonly labels?: UiKitLabelsOverride<"signaturePad"> | undefined;
}

/** A dashed signing line with a cross at its start. Replace the cross with `children`. */
export const SignaturePadGuide = React.forwardRef<HTMLDivElement, React.ComponentPropsWithoutRef<"div">>(function SignaturePadGuide(
	{ className, children, ...props },
	ref,
): React.JSX.Element {
	return (
		<div
			ref={ref}
			data-slot="signature-pad-guide"
			aria-hidden="true"
			className={cn(
				"pointer-events-none absolute inset-x-6 bottom-8 flex items-end gap-2 border-b border-dashed border-muted-foreground/40 pb-1.5 text-xs text-muted-foreground",
				className,
			)}
			{...props}>
			{children ?? (
				<svg viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" className="size-3">
					<path d="M2 2l8 8M10 2l-8 8" />
				</svg>
			)}
		</div>
	);
});

/** Shown only while the pad is empty and nobody is drawing. Defaults to the `placeholder` label. */
export const SignaturePadPlaceholder = React.forwardRef<HTMLDivElement, React.ComponentPropsWithoutRef<"div">>(function SignaturePadPlaceholder(
	{ className, children, ...props },
	ref,
): React.JSX.Element | null {
	const { isEmpty, isDrawing } = useSignaturePad();
	const { labels } = useSignaturePadConfig("SignaturePadPlaceholder");
	if (!isEmpty || isDrawing) {
		return null;
	}
	return (
		<div
			ref={ref}
			data-slot="signature-pad-placeholder"
			aria-hidden="true"
			className={cn("pointer-events-none absolute inset-0 flex items-center justify-center p-4 text-center text-sm text-muted-foreground", className)}
			{...props}>
			{children ?? labels.placeholder}
		</div>
	);
});

/**
 * Pins a group of controls to a corner of the area, above the ink. Top-end by
 * default: signatures run along the bottom, where `bottom-end` sat on the
 * guide line and under the last letters.
 */
export const SignaturePadControls = React.forwardRef<HTMLDivElement, SignaturePadControlsProps>(function SignaturePadControls(
	{ position = "top-end", className, ...props },
	ref,
): React.JSX.Element {
	const { labels } = useSignaturePadConfig("SignaturePadControls");
	return (
		<div
			ref={ref}
			role="group"
			aria-label={labels.controls}
			data-slot="signature-pad-controls"
			data-position={position}
			className={cn("absolute z-10 flex items-center gap-1", CONTROLS_POSITION_CLASS[position], className)}
			{...props}
		/>
	);
});

/** Clears every stroke. */
export const SignaturePadClear = React.forwardRef<HTMLElement, SignaturePadControlProps>(function SignaturePadClear(
	{ children, onClick, disabled, variant = "outline", size = "icon-sm", ...props },
	ref,
): React.JSX.Element {
	const api = useSignaturePad();
	const { labels } = useSignaturePadConfig("SignaturePadClear");
	const handleClick = React.useCallback(
		(event: ButtonClickEvent): void => {
			onClick?.(event);
			if (event.defaultPrevented) {
				return;
			}
			api.clear();
			api.focus();
		},
		[api, onClick],
	);
	return (
		<Button
			ref={ref}
			type="button"
			data-slot="signature-pad-clear"
			aria-label={children === undefined ? labels.clear : undefined}
			variant={variant}
			size={size}
			{...props}
			disabled={disabled === true || api.isEmpty || api.disabled || api.readOnly}
			onClick={handleClick}>
			{children ?? <BrushCleaningIcon aria-hidden="true" />}
		</Button>
	);
});

/** Removes the last stroke (⌘Z / Ctrl Z). */
export const SignaturePadUndo = React.forwardRef<HTMLElement, SignaturePadControlProps>(function SignaturePadUndo(
	{ children, onClick, disabled, variant = "outline", size = "icon-sm", ...props },
	ref,
): React.JSX.Element {
	const api = useSignaturePad();
	const { labels, undoDepth } = useSignaturePadConfig("SignaturePadUndo");
	const handleClick = React.useCallback(
		(event: ButtonClickEvent): void => {
			onClick?.(event);
			if (event.defaultPrevented) {
				return;
			}
			api.undo();
			if (undoDepth === 1) {
				api.focus();
			}
		},
		[api, onClick, undoDepth],
	);
	return (
		<Button
			ref={ref}
			type="button"
			data-slot="signature-pad-undo"
			aria-label={children === undefined ? labels.undo : undefined}
			variant={variant}
			size={size}
			{...props}
			disabled={disabled === true || !api.canUndo || api.disabled || api.readOnly}
			onClick={handleClick}>
			{children ?? <Undo2Icon aria-hidden="true" />}
		</Button>
	);
});

/** Puts back the last undone stroke (⌘⇧Z / Ctrl Y). */
export const SignaturePadRedo = React.forwardRef<HTMLElement, SignaturePadControlProps>(function SignaturePadRedo(
	{ children, onClick, disabled, variant = "outline", size = "icon-sm", ...props },
	ref,
): React.JSX.Element {
	const api = useSignaturePad();
	const { labels, redoDepth } = useSignaturePadConfig("SignaturePadRedo");
	const handleClick = React.useCallback(
		(event: ButtonClickEvent): void => {
			onClick?.(event);
			if (event.defaultPrevented) {
				return;
			}
			api.redo();
			if (redoDepth === 1) {
				api.focus();
			}
		},
		[api, onClick, redoDepth],
	);
	return (
		<Button
			ref={ref}
			type="button"
			data-slot="signature-pad-redo"
			aria-label={children === undefined ? labels.redo : undefined}
			variant={variant}
			size={size}
			{...props}
			disabled={disabled === true || !api.canRedo || api.disabled || api.readOnly}
			onClick={handleClick}>
			{children ?? <Redo2Icon aria-hidden="true" />}
		</Button>
	);
});

/** Serializes the pad and hands the result to `onSave`. Disabled while the pad is empty. */
export const SignaturePadSave = React.forwardRef<HTMLElement, SignaturePadSaveProps>(function SignaturePadSave(
	{ format = "png", options, onSave, children, onClick, disabled, variant = "outline", size = "icon-sm", ...props },
	ref,
): React.JSX.Element {
	const api = useSignaturePad();
	const { labels } = useSignaturePadConfig("SignaturePadSave");
	const handleClick = React.useCallback(
		(event: ButtonClickEvent): void => {
			onClick?.(event);
			if (event.defaultPrevented) {
				return;
			}
			onSave?.(api.serialize(format, options), api.strokes);
		},
		[api, format, onClick, onSave, options],
	);
	return (
		<Button
			ref={ref}
			type="button"
			data-slot="signature-pad-save"
			aria-label={children === undefined ? labels.save : undefined}
			variant={variant}
			size={size}
			{...props}
			disabled={disabled === true || api.isEmpty || api.disabled}
			onClick={handleClick}>
			{children ?? <SaveIcon aria-hidden="true" />}
		</Button>
	);
});

/**
 * Saved strokes as an inline SVG cropped to the ink, for lists, receipts and
 * documents. Needs no `SignaturePad` around it, and scales with CSS while the
 * ink keeps following `currentColor`. Renders nothing for an empty signature.
 */
export const SignaturePadPreview = React.forwardRef<SVGSVGElement, SignaturePadPreviewProps>(function SignaturePadPreview(
	{ strokes, padding = DEFAULT_PREVIEW_PADDING, color, labels: labelsOverride, className, ...props },
	ref,
): React.JSX.Element | null {
	const labels = useUiKitLabels("signaturePad", labelsOverride);
	const keyedStrokes = React.useMemo((): KeyedStroke[] => keyStrokes(strokes), [strokes]);
	if (strokes.length === 0) {
		return null;
	}
	const { x, y, width, height } = resolveFrame(strokes, { padding });
	return (
		<svg
			ref={ref}
			data-slot="signature-pad-preview"
			role="img"
			aria-label={labels.preview}
			viewBox={`${String(x)} ${String(y)} ${String(width)} ${String(height)}`}
			width={width}
			height={height}
			className={cn("h-auto max-w-full text-foreground", className)}
			{...props}>
			{keyedStrokes.map(({ key, stroke }): React.JSX.Element => (
				<path key={key} d={getSignaturePadStrokePath(stroke)} fill={stroke.color ?? color ?? "currentColor"} />
			))}
		</svg>
	);
});
