// The signature pad's public data types (plan F-09: split from components/signature-pad.tsx).
//
// **Design:** the stroke model and the export options are plain data shared by the pad, its exports and the preview
// (Single Responsibility: shapes only). Pointer types are validated with zod at the event boundary.

import { z } from "zod";

/** CSS pixels from the area's top-left corner, and the ink diameter there. */
export type SignaturePadPoint = [x: number, y: number, size: number];

export interface SignaturePadStroke {
	readonly points: SignaturePadPoint[];
	/** Recorded only when the pad has a `color`; otherwise the ink follows `currentColor`. */
	readonly color?: string;
}

export const SignaturePadPointerTypeSchema = z.enum(["mouse", "pen", "touch"]);

export type SignaturePadPointerType = z.infer<typeof SignaturePadPointerTypeSchema>;

/**
 * `auto` reads pen pressure and falls back to speed for mouse and touch,
 * whose `pressure` is a constant 0.5 on most hardware.
 */
export type SignaturePadSizing = "auto" | "pressure" | "velocity";

/** Data URLs for the image formats, the raw strokes for `json`. */
export type SignaturePadFormat = "png" | "jpeg" | "svg" | "json";

export type SignaturePadRasterType = "image/png" | "image/jpeg" | "image/webp";

export interface SignaturePadExportOptions {
	/** A fixed frame from the area's origin. Without both, the image is cropped to the ink. */
	readonly width?: number | undefined;
	readonly height?: number | undefined;
	/** Space kept around the ink when cropping. */
	readonly padding?: number | undefined;
	/** `false` keeps the area's origin instead of cropping to the ink. */
	readonly crop?: boolean | undefined;
	/** Ink for strokes that carry no colour of their own. */
	readonly color?: string | undefined;
	readonly background?: string | undefined;
	/** Raster only: pixels per CSS pixel. */
	readonly scale?: number | undefined;
	/** Raster only. */
	readonly type?: SignaturePadRasterType | undefined;
	readonly quality?: number | undefined;
}

/** Copy for the pad — the `signaturePad` family of `UiKitLabels`. */
export interface SignaturePadLabels {
	/** Accessible name of the drawing area, unless it has its own `aria-label` / `aria-labelledby`. */
	readonly area: string;
	/** `aria-roledescription` of the drawing area. */
	readonly roleDescription: string;
	/** Spoken status while the pad holds no ink. */
	readonly empty: string;
	/** Spoken status once the pad holds ink. */
	readonly signed: string;
	/** The status of a read-only pad ("Signed" → "Signed, read only"). */
	readonly readOnlyStatus: (status: string) => string;
	/** `SignaturePadPlaceholder` text. */
	readonly placeholder: string;
	readonly clear: string;
	readonly undo: string;
	readonly redo: string;
	readonly save: string;
	/** Accessible name of the `SignaturePadControls` group. */
	readonly controls: string;
	/** Accessible name of `SignaturePadPreview`. */
	readonly preview: string;
}
