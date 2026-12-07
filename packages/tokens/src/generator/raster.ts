// ============================================
// generator/raster.ts — the brand tile as RGBA pixels
// ============================================
// Draws the brand mark — on its rounded tile, or alone on transparency — into
// a square of pixels, for the PNG icons. Edges are anti-aliased by sampling a
// grid of points inside each pixel and averaging. Scanline-based: for each row
// of samples the covered spans (the tile, each facet) are worked out once and
// filled into a typed array; each run of equal samples has its colour worked
// out once, and a pixel row whose samples match the row above is copied, not
// recomputed (the flat tile above and below the mark). A 1024 px image renders
// in a few milliseconds. Pure arithmetic — no canvas, no dependency.

import type { BrandMarkFacet } from "../brand";
import { valueAt } from "./indexed";

/** The tile in the mark's coordinate box (24 units), with #rrggbb colours. */
export interface TileSpec {
	readonly size: number;
	readonly radius: number;
	readonly markScale: number;
	readonly markOffset: number;
	/** `null`: no tile — the mark alone on transparency (the native splash image). */
	readonly tileColor: string | null;
	readonly markColor: string;
}

interface Point {
	readonly x: number;
	readonly y: number;
}

interface Rgb {
	readonly red: number;
	readonly green: number;
	readonly blue: number;
}

interface Span {
	readonly from: number;
	readonly to: number;
}

/** Samples per pixel along each axis: 4 × 4 = 16 per pixel for small icons, where every pixel shows. */
const SMALL_ICON_SAMPLES_PER_AXIS = 4;
/** 2 × 2 from this size up: at app-icon sizes finer anti-aliasing is invisible, and 16 samples would cost seconds. */
const LARGE_ICON_PIXELS = 512;
const LARGE_ICON_SAMPLES_PER_AXIS = 2;
const HALF = 0.5;
const BYTE_MAX = 255;
const HEX_RADIX = 16;
const BYTES_PER_PIXEL = 4;
const OPAQUE = 1;
const TRANSPARENT = 0;
const NO_TILE: Rgb = { red: 0, green: 0, blue: 0 };
/** A sample off the tile (or, without a tile, off the canvas): it adds nothing. */
const OUTSIDE = -1;
const HEX_COLOR_PATTERN = /^#(?<red>[0-9a-f]{2})(?<green>[0-9a-f]{2})(?<blue>[0-9a-f]{2})$/u;
const NUMBER_PATTERN = /-?\d+(?:\.\d+)?/gu;

/**
 * Thrown for a colour that is not `#rrggbb`, or a facet path that is not a polygon of number pairs.
 *
 * **How to use:** thrown by {@link rasterizeTile}; fix the brand mark or the colour token.
 * **Where to use:** the rasterizer.
 * **Design:** a named error, so a bad input fails generation instead of drawing garbage.
 */
export class UnsupportedIconInputError extends Error {
	/**
	 * @param detail what could not be drawn.
	 *
	 * **How to use:** see the class.
	 * **Where to use:** see the class.
	 * **Design:** the message starts with what failed (rasterizing the icon).
	 */
	public constructor(detail: string) {
		super(`Cannot rasterize the icon: ${detail}`);
		this.name = "UnsupportedIconInputError";
	}
}

/**
 * `#rrggbb` as its three channels; throws {@link UnsupportedIconInputError} for anything else.
 *
 * **Design:** a validating parser with named regex groups (no index reads).
 */
function parseHex(color: string): Rgb {
	const groups = HEX_COLOR_PATTERN.exec(color)?.groups;
	if (groups?.red === undefined || groups.green === undefined || groups.blue === undefined) {
		throw new UnsupportedIconInputError(`${color} is not #rrggbb`);
	}
	return { red: Number.parseInt(groups.red, HEX_RADIX), green: Number.parseInt(groups.green, HEX_RADIX), blue: Number.parseInt(groups.blue, HEX_RADIX) };
}

/**
 * A facet's polygon (`M x y L x y … Z`), moved into tile coordinates.
 *
 * **Design:** pure geometry helper; rejects an odd coordinate count rather than guessing.
 */
function facetPolygon(facet: BrandMarkFacet, spec: TileSpec): readonly Point[] {
	const numbers = [...facet.path.matchAll(NUMBER_PATTERN)].map(([match]) => Number(match));
	if (numbers.length % 2 !== 0) {
		throw new UnsupportedIconInputError(`facet ${facet.name} has an odd number of coordinates`);
	}
	const points: Point[] = [];
	for (let index = 0; index < numbers.length; index += 2) {
		const [x = 0, y = 0] = numbers.slice(index, index + 2);
		points.push({ x: spec.markOffset + x * spec.markScale, y: spec.markOffset + y * spec.markScale });
	}
	return points;
}

/**
 * Where a horizontal line crosses a convex polygon, or `null` when it misses.
 *
 * **Design:** pure scanline-intersection helper (one span per convex facet).
 */
function polygonSpan(polygon: readonly Point[], y: number): Span | null {
	let from = Number.POSITIVE_INFINITY;
	let to = Number.NEGATIVE_INFINITY;
	polygon.forEach((current: Point, index: number): void => {
		const previous = valueAt(polygon, (index + polygon.length - 1) % polygon.length);
		if (current.y > y !== previous.y > y) {
			const x = previous.x + ((y - previous.y) * (current.x - previous.x)) / (current.y - previous.y);
			from = Math.min(from, x);
			to = Math.max(to, x);
		}
	});
	return from <= to ? { from, to } : null;
}

/**
 * Where a horizontal line crosses the rounded square. Every sample row lies inside it (`0 < y < size`), so it always
 * does.
 *
 * **Design:** pure geometry helper (circle inset in the corner rows).
 */
function roundedSquareSpan(size: number, radius: number, y: number): Span {
	const distanceIntoCorner = y < radius ? radius - y : y > size - radius ? y - (size - radius) : 0;
	const inset = radius - Math.sqrt(Math.max(0, radius ** 2 - distanceIntoCorner ** 2));
	return { from: inset, to: size - inset };
}

/**
 * Marks `share` on the sample columns a span covers (sample column `index` sits at `(index + ½) × step`).
 *
 * **Design:** a typed-array fill per span (no per-sample geometry), which is what keeps rendering fast.
 */
function fillSpan(shares: Float32Array, span: Span | null, step: number, share: number): void {
	if (span === null) {
		return;
	}
	const first = Math.max(0, Math.ceil(span.from / step - HALF));
	const last = Math.min(shares.length - 1, Math.floor(span.to / step - HALF));
	shares.fill(share, first, last + 1);
}

/** The colours one pixel row's samples are drawn in. */
interface RowColors {
	readonly tile: Rgb | null;
	readonly base: Rgb;
	readonly mark: Rgb;
}

/**
 * Adds one row of samples to the premultiplied pixel sums. Each run of equal
 * samples has its colour terms computed once; every sample still adds them in
 * the same order as a per-sample loop, so the sums — and the bytes — are
 * exactly the same.
 *
 * **Design:** run-length optimisation that keeps the arithmetic order identical (byte-identical output).
 */
function accumulateSampleRow(sums: Float64Array, shares: Float32Array, samplesPerAxis: number, colors: RowColors): void {
	let column = 0;
	while (column < shares.length) {
		const markShare = valueAt(shares, column);
		let runEnd = column + 1;
		while (runEnd < shares.length && shares[runEnd] === markShare) {
			runEnd += 1;
		}
		if (markShare !== OUTSIDE) {
			const tileShare = colors.tile === null ? TRANSPARENT : OPAQUE - markShare;
			const markRed = colors.mark.red * markShare;
			const markGreen = colors.mark.green * markShare;
			const markBlue = colors.mark.blue * markShare;
			const baseRed = colors.base.red * tileShare;
			const baseGreen = colors.base.green * tileShare;
			const baseBlue = colors.base.blue * tileShare;
			for (let sample = column; sample < runEnd; sample += 1) {
				const offset = Math.floor(sample / samplesPerAxis) * BYTES_PER_PIXEL;
				sums[offset] = valueAt(sums, offset) + markRed + baseRed;
				sums[offset + 1] = valueAt(sums, offset + 1) + markGreen + baseGreen;
				sums[offset + 2] = valueAt(sums, offset + 2) + markBlue + baseBlue;
				sums[offset + 3] = valueAt(sums, offset + 3) + markShare + tileShare;
			}
		}
		column = runEnd;
	}
}

/**
 * Whether two pixel rows were sampled identically (and so draw identical pixels).
 *
 * **Design:** lets a flat row be copied instead of recomputed.
 */
function sameSamples(left: Float32Array, right: Float32Array): boolean {
	for (let index = 0; index < left.length; index += 1) {
		if (left[index] !== right[index]) {
			return false;
		}
	}
	return true;
}

/**
 * RGBA bytes, row by row, of the mark (on its tile, unless `tileColor` is null) drawn into `pixels` × `pixels`,
 * anti-aliased by supersampling (4 × 4 per pixel for small icons, 2 × 2 from 512 px).
 *
 * **How to use:** `encodePng(size, size, rasterizeTile(tileSpec, BRAND_MARK_FACETS, size))`.
 * **Where to use:** the favicon and mobile-asset renderers.
 * **Design:** pure arithmetic (no canvas, no dependency) — deterministic pixels for committed icons; scanline spans
 * and row reuse keep a 1024 px icon to milliseconds.
 */
export function rasterizeTile(spec: TileSpec, facets: readonly BrandMarkFacet[], pixels: number): Uint8Array {
	const tile = spec.tileColor === null ? null : parseHex(spec.tileColor);
	const colors: RowColors = { tile, base: tile ?? NO_TILE, mark: parseHex(spec.markColor) };
	const polygons = facets.map((facet: BrandMarkFacet) => ({ polygon: facetPolygon(facet, spec), opacity: facet.opacity }));
	const samplesPerAxis = pixels >= LARGE_ICON_PIXELS ? LARGE_ICON_SAMPLES_PER_AXIS : SMALL_ICON_SAMPLES_PER_AXIS;
	const samples = samplesPerAxis * samplesPerAxis;
	const sampleColumns = pixels * samplesPerAxis;
	/** Distance between neighbouring samples, in tile units. */
	const step = spec.size / sampleColumns;
	const rowBytes = pixels * BYTES_PER_PIXEL;
	const bytes = new Uint8Array(pixels * rowBytes);
	// Per sample of the current pixel row (its sample rows one after another): the mark's share there, or OUTSIDE when off the tile.
	let rowShares = new Float32Array(samplesPerAxis * sampleColumns);
	// The same for the row above, to recognise a row that draws exactly like it.
	let previousShares = new Float32Array(rowShares.length);
	// Premultiplied sums for one row of pixels.
	const sums = new Float64Array(rowBytes);

	for (let row = 0; row < pixels; row += 1) {
		for (let sampleY = 0; sampleY < samplesPerAxis; sampleY += 1) {
			const y = (row * samplesPerAxis + sampleY + HALF) * step;
			const shares = rowShares.subarray(sampleY * sampleColumns, (sampleY + 1) * sampleColumns);
			shares.fill(OUTSIDE);
			fillSpan(shares, tile === null ? { from: 0, to: spec.size } : roundedSquareSpan(spec.size, spec.radius, y), step, TRANSPARENT);
			// The facets do not overlap; each paints its own span over the tile.
			for (const { polygon, opacity } of polygons) {
				fillSpan(shares, polygonSpan(polygon, y), step, opacity);
			}
		}
		const target = row * rowBytes;
		if (row > 0 && sameSamples(rowShares, previousShares)) {
			bytes.copyWithin(target, target - rowBytes, target);
		} else {
			sums.fill(0);
			for (let sampleY = 0; sampleY < samplesPerAxis; sampleY += 1) {
				accumulateSampleRow(sums, rowShares.subarray(sampleY * sampleColumns, (sampleY + 1) * sampleColumns), samplesPerAxis, colors);
			}
			for (let column = 0; column < pixels; column += 1) {
				const offset = column * BYTES_PER_PIXEL;
				const alpha = valueAt(sums, offset + 3);
				const unpremultiply = alpha === 0 ? 0 : 1 / alpha;
				bytes[target + offset] = Math.round(valueAt(sums, offset) * unpremultiply);
				bytes[target + offset + 1] = Math.round(valueAt(sums, offset + 1) * unpremultiply);
				bytes[target + offset + 2] = Math.round(valueAt(sums, offset + 2) * unpremultiply);
				bytes[target + offset + 3] = Math.round((alpha / samples) * BYTE_MAX);
			}
		}
		[previousShares, rowShares] = [rowShares, previousShares];
	}
	return bytes;
}
