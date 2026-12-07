// ============================================
// report-fonts.ts — the font families a PDF report is drawn with, one per script
// ============================================
// PDF text needs an embedded font that has every glyph, and PDFKit does not fall back from one font to another per
// glyph. So a report's text is split into runs by Unicode script (`segmentByScript`) and each run is drawn in the
// family registered for its script. A product lists its families (`ReportFontFamily[]`: code-point ranges, two font
// files, a licence) — adding a language is one more entry; the kit never ships or chooses fonts.
//
// Font files are referenced by `file:` URLs. A bundler that understands `new URL("<relative path>", import.meta.url)`
// (rspack, webpack, Vite) emits each file as an asset next to the bundle; unbundled (vitest, tsx) the URL resolves
// next to the source file — either way independent of the process's working directory.
//
// Design: pure functions over data (no I/O here — loading and validating is `ReportFontRegistry`'s job: Single
// Responsibility). Which family draws a code point is a Strategy passed into `segmentByScript`.

import { z } from "zod";

/** A closed range of Unicode code points. */
export interface CodePointRange {
	readonly first: number;
	readonly last: number;
}

/** The two weights every family provides. */
export type ReportFontWeight = "regular" | "bold";

/** Every weight, in load order. */
export const REPORT_FONT_WEIGHTS: readonly ReportFontWeight[] = ["regular", "bold"];

/** One font file of a family. */
export interface ReportFontFile {
	/** `file:` URL of the font (see the header). */
	readonly url: URL;
	/** SHA-256 of the file — a product's test pins it to the file it reviewed. */
	readonly sha256: string;
}

/** One script's font family. */
export interface ReportFontFamily {
	/** Stable key (also the PDFKit font-name prefix). */
	readonly key: string;
	/** `familyName` the font file must report. */
	readonly familyName: string;
	/** Code points that must be drawn with this family. Empty for the fallback family. */
	readonly ranges: readonly CodePointRange[];
	readonly files: Readonly<Record<ReportFontWeight, ReportFontFile>>;
	/** The family's licence, shipped next to the files. */
	readonly licenceUrl: URL;
	/** Where the files come from (a package and version, a URL). */
	readonly source: string;
	/** Text the family must be able to draw — checked when the fonts load. */
	readonly sampleText: string;
}

/** Key of the family every code point outside the other families' ranges uses (Latin letters, digits, punctuation). */
export const FALLBACK_FONT_KEY = "latin";

/** A piece of text drawn with one font family. */
export interface ScriptRun {
	readonly text: string;
	readonly fontKey: string;
}

/** One character's code point (as `Array.from` splits a string: a surrogate pair is one character). */
const CodePointSchema = z.number().int().nonnegative();

/** Letters and combining marks: they belong to a script (unlike spaces, digits, punctuation, symbols, joiners). */
const LETTER_OR_MARK = /^[\p{L}\p{M}]$/u;

/**
 * The code point of one `character` of a string split with `Array.from`.
 *
 * **How to use:** `Array.from(text).map(codePointOf)`.
 * **Where to use:** glyph-coverage checks of font text.
 * **Design:** pure function; the zod parse turns "no code point" (an empty string) into a loud error.
 */
export function codePointOf(character: string): number {
	return CodePointSchema.parse(character.codePointAt(0));
}

/**
 * Splits `text` into runs, each drawn with one font family:
 * - a code point `familyOf` assigns to a family belongs to that family;
 * - a neutral code point (space, punctuation, digits, joiners — `familyOf` gives `undefined`) stays in the current
 *   run when that family can draw it, so "中文 2026" or "हिन्दी।" stay one run; otherwise it goes to the fallback;
 * - leading neutrals join the first scripted run when it can draw them.
 * Combining marks live in their script's block, so a cluster is never split.
 *
 * **How to use:** `segmentByScript(text, (cp) => familyForCodePoint(families, cp), (key, cp) => fonts.get(key).hasGlyph(cp))`.
 * **Where to use:** before measuring or drawing any string in a PDF (`ReportFontRegistry.segment` does this).
 * **Design:** pure function with two injected strategies (which family, can it draw).
 */
export function segmentByScript(text: string, familyOf: (codePoint: number) => string | undefined, canDraw: (fontKey: string, codePoint: number) => boolean): ScriptRun[] {
	const characters = Array.from(text, (character): { readonly character: string; readonly codePoint: number; readonly own: string | undefined } => {
		const codePoint = codePointOf(character);
		return { character, codePoint, own: familyOf(codePoint) };
	});
	const runs: { text: string; fontKey: string }[] = [];
	characters.forEach(({ character, codePoint, own }, index) => {
		const last = runs.at(-1);
		const previous = last?.fontKey ?? characters.slice(index + 1).find((next) => next.own !== undefined)?.own;
		const key = own ?? (previous !== undefined && canDraw(previous, codePoint) ? previous : FALLBACK_FONT_KEY);
		if (last?.fontKey === key) {
			last.text += character;
		} else {
			runs.push({ text: character, fontKey: key });
		}
	});
	return runs;
}

/**
 * The family that must draw `codePoint`: the one whose ranges contain it; the fallback for any other letter or mark;
 * `undefined` for a neutral character, which follows the surrounding run (see {@link segmentByScript}).
 *
 * **How to use:** the `familyOf` strategy of {@link segmentByScript}: `(cp) => familyForCodePoint(families, cp)`.
 * **Where to use:** script segmentation.
 * **Design:** pure function.
 */
export function familyForCodePoint(families: readonly ReportFontFamily[], codePoint: number): string | undefined {
	const family = families.find((candidate) => candidate.ranges.some((range) => codePoint >= range.first && codePoint <= range.last));
	if (family !== undefined) {
		return family.key;
	}
	return LETTER_OR_MARK.test(String.fromCodePoint(codePoint)) ? FALLBACK_FONT_KEY : undefined;
}
