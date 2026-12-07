// The live stroke under the pointer: sampling, smoothing, width, and when a press may start or end a stroke (plan
// F-09: split from the 313-line `SignaturePadArea`).
//
// **Design:** Single Responsibility — the ink model as plain functions over a `LiveStroke` record, no React; the area
// hook binds them to pointer events. Pointer types are parsed with zod at the event boundary.

import { itemAt } from "@workspace/shared";

import type { SignaturePadConfig } from "./signature-pad-context";
import { round } from "./signature-pad-geometry";
import { SignaturePadPointerTypeSchema, type SignaturePadPointerType, type SignaturePadPoint, type SignaturePadStroke } from "./signature-pad-types";

/** The stroke being drawn: its samples, where the area sits, and the running speed and width. */
export interface LiveStroke {
	readonly pointerId: number;
	readonly pointerType: SignaturePadPointerType;
	readonly points: SignaturePadPoint[];
	readonly left: number;
	readonly top: number;
	readonly scaleX: number;
	readonly scaleY: number;
	time: number;
	velocity: number;
	size: number;
	/* The unsmoothed last position. Streamline trails the pointer, so without
	   it a stroke lifted in motion ended short (12px on a fast 200px line). */
	rawX: number;
	rawY: number;
}

/** A pen at rest is slow, so a stroke starts near full width (a tap at the midpoint left a dot a third the weight of the line). */
const RESTING_WIDTH_RATIO = 0.8;
/** How far streamline smoothing can hold a point back from the pointer, at full `smoothing`. */
const STREAMLINE_STRENGTH = 0.85;
/** Smoothed samples closer than this (CSS px) to the previous point are dropped. */
const MIN_SAMPLE_DISTANCE = 0.75;
/** Floor for the time between samples, so two samples in one millisecond do not divide by zero. */
const MIN_SAMPLE_INTERVAL_MS = 1;
/** Weight of the previous velocity in the running average (the new sample takes the rest). */
const VELOCITY_MEMORY = 0.3;
/** How quickly the ink width eases toward its target per sample. */
const WIDTH_EASING = 0.35;
/** The raw end point is appended when the smoothed line stops at least this far (CSS px) short of it. */
const MIN_TAIL_DISTANCE = 0.5;
const PRIMARY_MOUSE_BUTTON = 0;
const SHORTCUT_LETTER = /^[a-z]$/;
const KEY_CODE_PREFIX = /^Key/;

/** Adds one pointer sample: streamlined, dropped when too close, its width from pressure or speed. */
export function addSample(live: LiveStroke, config: SignaturePadConfig, clientX: number, clientY: number, pressure: number, time: number): void {
	const x = (clientX - live.left) * live.scaleX;
	const y = (clientY - live.top) * live.scaleY;
	live.rawX = x;
	live.rawY = y;
	const { minWidth, maxWidth, sizing, smoothing } = config;
	const usePressure = sizing === "pressure" || (sizing === "auto" && live.pointerType === "pen");
	const pressed = minWidth + (maxWidth - minWidth) * Math.min(pressure, 1);
	const previous = live.points.at(-1);

	if (previous === undefined) {
		live.size = usePressure ? pressed : minWidth + (maxWidth - minWidth) * RESTING_WIDTH_RATIO;
		live.time = time;
		live.points.push([round(x), round(y), round(live.size)]);
		return;
	}

	/* Streamline: each point moves only part of the way toward the pointer. */
	const [previousX, previousY] = previous;
	const follow = 1 - smoothing * STREAMLINE_STRENGTH;
	const sx = previousX + (x - previousX) * follow;
	const sy = previousY + (y - previousY) * follow;
	const distance = Math.hypot(sx - previousX, sy - previousY);
	if (distance < MIN_SAMPLE_DISTANCE) {
		return;
	}
	const speed = distance / Math.max(time - live.time, MIN_SAMPLE_INTERVAL_MS);
	live.velocity = live.velocity * VELOCITY_MEMORY + speed * (1 - VELOCITY_MEMORY);
	live.time = time;
	const target = usePressure ? pressed : Math.max(maxWidth / (live.velocity + 1), minWidth);
	live.size += (target - live.size) * WIDTH_EASING;
	live.points.push([round(sx), round(sy), round(live.size)]);
}

/** A fast pen reports several samples per frame; the coalesced list keeps curves round. Not every engine has it. */
export function readCoalescedSamples(event: PointerEvent): PointerEvent[] {
	try {
		const samples = event.getCoalescedEvents();
		return samples.length > 0 ? samples : [event];
	} catch {
		return [event];
	}
}

/**
 * Layout pixels per rendered pixel on one axis: 2 inside an ancestor drawn at half size. A box with no size on
 * either side has no scale to read, so it maps one to one (never a zero or infinite factor, which would turn every
 * point into NaN).
 */
function layoutScale(layoutSize: number, renderedSize: number): number {
	return layoutSize > 0 && renderedSize > 0 ? layoutSize / renderedSize : 1;
}

/** The event's pointer type, or `mouse` for one the pad does not know. */
export function toPointerType(pointerType: string): SignaturePadPointerType {
	const parsed = SignaturePadPointerTypeSchema.safeParse(pointerType);
	return parsed.success ? parsed.data : "mouse";
}

/** Whether a press may start a stroke: an interactive pad, on the area itself, the primary pointer and button, of an accepted type. */
export function acceptsPress(event: React.PointerEvent<HTMLDivElement>, config: SignaturePadConfig, pointerType: SignaturePadPointerType): boolean {
	return !(
		event.defaultPrevented ||
		!config.interactive ||
		event.target !== event.currentTarget ||
		!event.isPrimary ||
		(pointerType === "mouse" && event.button !== PRIMARY_MOUSE_BUTTON) ||
		(config.pointerTypes !== undefined && !config.pointerTypes.includes(pointerType))
	);
}

/** A new live stroke for a press on `area`, mapped into the area's own coordinate space. */
export function beginLiveStroke(event: React.PointerEvent<HTMLDivElement>, area: HTMLDivElement, pointerType: SignaturePadPointerType): LiveStroke {
	const rect = area.getBoundingClientRect();
	const scaleX = layoutScale(area.offsetWidth, rect.width);
	const scaleY = layoutScale(area.offsetHeight, rect.height);
	return {
		pointerId: event.pointerId,
		pointerType,
		points: [],
		/* The ink layer starts inside the border, and a transformed ancestor
		   (a zooming dialog) scales the rect but not the coordinate space. */
		left: rect.left + area.clientLeft / scaleX,
		top: rect.top + area.clientTop / scaleY,
		scaleX,
		scaleY,
		time: event.timeStamp,
		velocity: 0,
		size: 0,
		rawX: 0,
		rawY: 0,
	};
}

/** The stroke a finished live stroke commits: its points with the raw end appended when the line stopped short of it. */
export function finishedStroke(live: LiveStroke, color: string | undefined): SignaturePadStroke {
	// The press itself always laid the first point, so a last point exists; the raw pointer stands in otherwise.
	const [lastX, lastY] = itemAt(live.points, -1, [live.rawX, live.rawY, live.size]);
	if (Math.hypot(live.rawX - lastX, live.rawY - lastY) >= MIN_TAIL_DISTANCE) {
		live.points.push([round(live.rawX), round(live.rawY), round(live.size)]);
	}
	return color === undefined ? { points: live.points } : { points: live.points, color };
}

/**
 * The shortcut letter of a key press: the typed Latin letter, else the physical key when the layout types no Latin
 * letter (Cyrillic, Greek, Hebrew), so the shortcut survives a layout switch.
 */
export function shortcutLetterOf(event: React.KeyboardEvent<HTMLDivElement>): string {
	const typed = event.key.toLowerCase();
	return SHORTCUT_LETTER.test(typed) ? typed : event.code.replace(KEY_CODE_PREFIX, "").toLowerCase();
}
