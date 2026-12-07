// Stroke outlines and bounds (plan F-09: split from components/signature-pad.tsx).
//
// **Design:** pure functions from stroke data to SVG path data (Single Responsibility: geometry only, no React, no
// DOM), shared by the live pad, every export and the preview, so all three draw the same ink.

import { itemAt, LIST_SLOT_INDEX } from "@workspace/shared";

import type { SignaturePadPoint, SignaturePadStroke } from "./signature-pad-types";

/** Path coordinates keep two decimals. */
const PATH_PRECISION = 100;
/** The smallest dot a tap leaves, in CSS pixels. */
const MIN_DOT_RADIUS = 0.25;
/* Past ~100 degrees the averaged tangent flips and the outline pinches, so a
   stroke is split there and each piece gets its own round caps. */
const CORNER_COS = -0.17;
/** Neighbours closer than this share the previous normal. */
const MIN_NORMAL_LENGTH = 1e-6;

type Offset = readonly [x: number, y: number];

/** One outline's points: never empty, so its first point always exists. */
type NonEmptyPoints = [SignaturePadPoint, ...SignaturePadPoint[]];

/** `value` rounded to the path precision (two decimals). */
export const round = (value: number): number => Math.round(value * PATH_PRECISION) / PATH_PRECISION;
const pair = (x: number, y: number): string => `${String(round(x))} ${String(round(y))}`;
const pairOf = ([x, y]: Offset): string => pair(x, y);

function circlePath(x: number, y: number, r: number): string {
	const radius = round(Math.max(r, MIN_DOT_RADIUS));
	const diameter = String(round(radius * 2));
	const back = String(round(-radius * 2));
	return `M${pair(x - radius, y)}a${String(radius)} ${String(radius)} 0 1 0 ${diameter} 0a${String(radius)} ${String(radius)} 0 1 0 ${back} 0Z`;
}

function midpoint([x, y]: Offset, [nextX, nextY]: Offset): string {
	return pair((x + nextX) / 2, (y + nextY) / 2);
}

/** The left and right offsets of every point, along the averaged normal there. */
function offsetsOf(segment: NonEmptyPoints): { readonly left: Offset[]; readonly right: Offset[] } {
	const left: Offset[] = [];
	const right: Offset[] = [];
	let nx = 0;
	let ny = 1;
	segment.forEach((point, index): void => {
		const [ax, ay] = segment[index - 1] ?? point;
		const [bx, by] = segment[index + 1] ?? point;
		const length = Math.hypot(bx - ax, by - ay);
		if (length > MIN_NORMAL_LENGTH) {
			nx = -(by - ay) / length;
			ny = (bx - ax) / length;
		}
		const [x, y, size] = point;
		const r = size / 2;
		left.push([x + nx * r, y + ny * r]);
		right.push([x - nx * r, y - ny * r]);
	});
	return { left, right };
}

/**
 * One filled outline: the left offset forward, a round cap, the right offset
 * back, a round cap. Every arc sweeps the same way as the outline itself, so
 * overlapping pieces and self-crossing loops add up under the default
 * `nonzero` fill instead of punching holes.
 */
function outlinePath(segment: NonEmptyPoints): string {
	const [start] = segment;
	const end = itemAt(segment, -1, start);
	const [startX, startY, startSize] = start;
	if (segment.length === 1) {
		return circlePath(startX, startY, startSize / 2);
	}
	const { left, right } = offsetsOf(segment);

	// One offset per point on each side, so every index read below is in range; the centre stands in otherwise.
	const centre: Offset = [startX, startY];
	const firstLeft = itemAt(left, LIST_SLOT_INDEX.first, centre);
	const firstRight = itemAt(right, LIST_SLOT_INDEX.first, centre);
	const lastLeft = itemAt(left, -1, centre);
	const lastRight = itemAt(right, -1, centre);
	const [, , endSize] = end;
	const endRadius = String(round(endSize / 2));
	const startRadius = String(round(startSize / 2));
	const last = left.length - 1;

	let d = `M${pairOf(firstLeft)}`;
	for (let index = 1; index < last; index++) {
		const current = itemAt(left, index, centre);
		d += `Q${pairOf(current)} ${midpoint(current, itemAt(left, index + 1, centre))}`;
	}
	d += `L${pairOf(lastLeft)}A${endRadius} ${endRadius} 0 0 0 ${pairOf(lastRight)}`;
	for (let index = last - 1; index > 0; index--) {
		const current = itemAt(right, index, centre);
		d += `Q${pairOf(current)} ${midpoint(current, itemAt(right, index - 1, centre))}`;
	}
	return `${d}L${pairOf(firstRight)}A${startRadius} ${startRadius} 0 0 0 ${pairOf(firstLeft)}Z`;
}

function isCorner([ax, ay]: SignaturePadPoint, [bx, by]: SignaturePadPoint, [cx, cy]: SignaturePadPoint): boolean {
	const ux = bx - ax;
	const uy = by - ay;
	const vx = cx - bx;
	const vy = cy - by;
	const lengths = Math.hypot(ux, uy) * Math.hypot(vx, vy);
	return lengths > 0 && (ux * vx + uy * vy) / lengths < CORNER_COS;
}

/**
 * The SVG path data of one stroke's filled outline, shared by the pad and every export.
 *
 * **How to use:** `<path d={getSignaturePadStrokePath(stroke)} />`.
 * **Where to use:** drawing a stored stroke anywhere (SVG, canvas `Path2D`).
 */
export function getSignaturePadStrokePath(stroke: SignaturePadStroke): string {
	const [first, ...rest] = stroke.points;
	if (first === undefined) {
		return "";
	}
	// A corner ends one outline and starts the next at the same point.
	let d = "";
	let segment: NonEmptyPoints = [first];
	let previous = first;
	rest.forEach((current, index): void => {
		segment.push(current);
		const next = rest.at(index + 1);
		if (next !== undefined && isCorner(previous, current, next)) {
			d += outlinePath(segment);
			segment = [current];
		}
		previous = current;
	});
	return d + outlinePath(segment);
}

export interface SignaturePadBounds {
	readonly x: number;
	readonly y: number;
	readonly width: number;
	readonly height: number;
}

/**
 * The ink's bounding box, stroke width included, or `null` when there is no ink.
 *
 * **Where to use:** cropping an export or a preview to the ink.
 */
export function getSignaturePadBounds(strokes: readonly SignaturePadStroke[]): SignaturePadBounds | null {
	let minX = Infinity;
	let minY = Infinity;
	let maxX = -Infinity;
	let maxY = -Infinity;
	for (const stroke of strokes) {
		for (const [x, y, size] of stroke.points) {
			const r = size / 2;
			minX = Math.min(minX, x - r);
			minY = Math.min(minY, y - r);
			maxX = Math.max(maxX, x + r);
			maxY = Math.max(maxY, y + r);
		}
	}
	if (minX === Infinity) {
		return null;
	}
	return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

/** A stroke with a stable React key. */
export interface KeyedStroke {
	readonly key: string;
	readonly stroke: SignaturePadStroke;
}

/** Stable React keys from stroke content (start point and length), numbered when two strokes collide. */
export function keyStrokes(strokes: readonly SignaturePadStroke[]): KeyedStroke[] {
	const seen = new Map<string, number>();
	return strokes.map((stroke): KeyedStroke => {
		const base = `${stroke.points.at(0)?.join(",") ?? ""}:${String(stroke.points.length)}`;
		const count = seen.get(base) ?? 0;
		seen.set(base, count + 1);
		return { key: `${base}#${String(count)}`, stroke };
	});
}
