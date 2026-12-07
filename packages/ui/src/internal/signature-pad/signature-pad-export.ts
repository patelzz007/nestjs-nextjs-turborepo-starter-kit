// Exporting strokes as SVG, raster images and form values (plan F-09: split from components/signature-pad.tsx).
//
// **Design:** pure functions over stroke data, plus the canvas drawing the raster formats need (Single
// Responsibility: export only). Colours default to tokens and system colours, never literals.

import { getSignaturePadBounds, getSignaturePadStrokePath, type SignaturePadBounds } from "./signature-pad-geometry";
import type { SignaturePadExportOptions, SignaturePadFormat, SignaturePadStroke } from "./signature-pad-types";

/** Space kept around the ink when an export crops to it. */
const DEFAULT_EXPORT_PADDING = 8;
/** Space kept around the ink in `SignaturePadPreview`. */
export const DEFAULT_PREVIEW_PADDING = 4;
/** Raster pixels per CSS pixel, so an export stays sharp on a high-density screen. */
const DEFAULT_RASTER_SCALE = 2;
/** The size of an empty export's frame. */
const EMPTY_FRAME_SIZE = 1;
/** Ink of the standalone SVG export: inherits where the SVG is inlined, black in a viewer. */
const SVG_INK_FALLBACK = "currentColor";
/** System colours (theme-aware, not literals) for a raster export with no area to read tokens from. */
const RASTER_INK_FALLBACK = "CanvasText";
const RASTER_PAPER_FALLBACK = "Canvas";
const BACKGROUND_TOKEN = "--background";

/** The frame an export draws: a fixed size, the area's origin (`crop: false`), or the ink plus padding. */
export function resolveFrame(strokes: readonly SignaturePadStroke[], options: SignaturePadExportOptions): SignaturePadBounds {
	const { width, height, padding = DEFAULT_EXPORT_PADDING, crop = true } = options;
	if (width !== undefined && height !== undefined) {
		return { x: 0, y: 0, width, height };
	}
	const bounds = getSignaturePadBounds(strokes);
	if (bounds === null) {
		return { x: 0, y: 0, width: width ?? EMPTY_FRAME_SIZE, height: height ?? EMPTY_FRAME_SIZE };
	}
	if (!crop) {
		return {
			x: 0,
			y: 0,
			width: width ?? Math.ceil(bounds.x + bounds.width + padding),
			height: height ?? Math.ceil(bounds.y + bounds.height + padding),
		};
	}
	/* Round the edges, not the size: flooring x and ceiling only the width
	   could leave the right and bottom edges up to 1px inside the ink. */
	const x = Math.floor(bounds.x - padding);
	const y = Math.floor(bounds.y - padding);
	return { x, y, width: Math.ceil(bounds.x + bounds.width + padding) - x, height: Math.ceil(bounds.y + bounds.height + padding) - y };
}

const ATTRIBUTE_SPECIALS = /[&"<>]/g;
const escapeAttribute = (value: string): string => value.replace(ATTRIBUTE_SPECIALS, (char): string => `&#${String(char.charCodeAt(0))};`);

/** A standalone SVG document string. */
export function signaturePadToSVG(strokes: readonly SignaturePadStroke[], options: SignaturePadExportOptions = {}): string {
	const { x, y, width, height } = resolveFrame(strokes, options);
	const color = options.color ?? SVG_INK_FALLBACK;
	const frame = `x="${String(x)}" y="${String(y)}" width="${String(width)}" height="${String(height)}"`;
	const background = options.background === undefined || options.background === "" ? "" : `<rect ${frame} fill="${escapeAttribute(options.background)}"/>`;
	const paths = strokes
		.map((stroke): string => {
			const d = getSignaturePadStrokePath(stroke);
			return d === "" ? "" : `<path d="${d}" fill="${escapeAttribute(stroke.color ?? color)}"/>`;
		})
		.join("");
	return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${String(x)} ${String(y)} ${String(width)} ${String(height)}" width="${String(width)}" height="${String(height)}">${background}${paths}</svg>`;
}

/** The CSS variable's value on the document root. Only the raster export reads it, after it has made its canvas, so a document exists. */
function readRootToken(name: string): string {
	return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

function drawToCanvas(strokes: readonly SignaturePadStroke[], options: SignaturePadExportOptions): HTMLCanvasElement {
	const { x, y, width, height } = resolveFrame(strokes, options);
	const scale = options.scale ?? DEFAULT_RASTER_SCALE;
	const canvas = document.createElement("canvas");
	canvas.width = Math.max(1, Math.round(width * scale));
	canvas.height = Math.max(1, Math.round(height * scale));

	const context = canvas.getContext("2d");
	if (context === null) {
		return canvas;
	}
	context.scale(scale, scale);
	context.translate(-x, -y);

	/* JPEG has no alpha, so transparent ink would land on black: it gets the theme's page colour. */
	const background = options.background ?? (options.type === "image/jpeg" ? readRootToken(BACKGROUND_TOKEN) || RASTER_PAPER_FALLBACK : "");
	if (background !== "") {
		context.fillStyle = background;
		context.fillRect(x, y, width, height);
	}
	for (const stroke of strokes) {
		const d = getSignaturePadStrokePath(stroke);
		if (d !== "") {
			context.fillStyle = stroke.color ?? options.color ?? RASTER_INK_FALLBACK;
			context.fill(new Path2D(d));
		}
	}
	return canvas;
}

/** A PNG data URL, or `type`. Browser only: call it from a handler or an effect, never while rendering. */
export function signaturePadToDataURL(strokes: readonly SignaturePadStroke[], options: SignaturePadExportOptions = {}): string {
	return drawToCanvas(strokes, options).toDataURL(options.type ?? "image/png", options.quality);
}

/** For uploads: a `Blob` skips the base64 inflation of a data URL. Browser only. */
export function signaturePadToBlob(strokes: readonly SignaturePadStroke[], options: SignaturePadExportOptions = {}): Promise<Blob | null> {
	return new Promise<Blob | null>((resolve): void => {
		drawToCanvas(strokes, options).toBlob(resolve, options.type ?? "image/png", options.quality);
	});
}

/** One string per format, and `""` for an empty pad so a `required` field fails. `png` and `jpeg` need a browser. */
export function serializeSignaturePad(strokes: readonly SignaturePadStroke[], format: SignaturePadFormat = "svg", options: SignaturePadExportOptions = {}): string {
	if (strokes.length === 0) {
		return "";
	}
	if (format === "json") {
		return JSON.stringify(strokes);
	}
	if (format === "svg") {
		return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(signaturePadToSVG(strokes, options))}`;
	}
	return signaturePadToDataURL(strokes, { ...options, type: format === "jpeg" ? "image/jpeg" : "image/png" });
}

/** The area's own token-driven colours as export defaults, and its rendered size for `crop: false`. */
export function withAreaDefaults(area: HTMLDivElement | null, options: SignaturePadExportOptions = {}): SignaturePadExportOptions {
	if (area === null) {
		return options;
	}
	const computed = getComputedStyle(area);
	const ink = computed.color === "" ? undefined : computed.color;
	const paper = computed.getPropertyValue(BACKGROUND_TOKEN).trim();
	const background = options.type === "image/jpeg" && paper !== "" ? paper : undefined;
	const framed = options.crop === false ? { width: options.width ?? area.clientWidth, height: options.height ?? area.clientHeight } : {};
	return { color: ink, background, ...options, ...framed };
}
