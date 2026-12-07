// ============================================
// testing/report-files.ts — read exported report files back, for tests
// ============================================
// Turn the bytes of a CSV / XLSX / PDF export into something a test can assert on, WITHOUT the libraries that wrote
// them: a PDF's text is read from its (inflated) content streams, an XLSX's parts from the zip.
//
// Design: small pure readers (no state). They understand exactly what PDFKit writes (Type0 fonts with a `ToUnicode`
// CMap, Flate content streams) — enough to assert on, not a general PDF parser. Every regex match's named groups are
// parsed with a zod schema (the repository's boundary rule: no unchecked group access).

import type { Readable } from "node:stream";
import { inflateSync } from "node:zlib";

import { isStringPrimitive } from "@kit/core/contracts";
import { strFromU8, unzipSync } from "fflate";
import { z } from "zod";

/** Hex digits of one glyph code in a Type0 font's text operand. */
const GLYPH_CODE = /.{4}/g;
const HEX_RADIX = 16;
/** What a glyph code with no `ToUnicode` entry reads as (U+FFFD REPLACEMENT CHARACTER). */
const REPLACEMENT_CHARACTER = String.fromCodePoint(0xfffd);

const PDF_OBJECT = /(?<id>\d+) 0 obj\b(?<body>[\s\S]*?)endobj/g;
const BF_RANGE = /<(?<start>[0-9a-fA-F]+)>\s*<(?<end>[0-9a-fA-F]+)>\s*\[(?<targets>[^\]]*)\]/g;
const BF_CHAR_BLOCK = /beginbfchar(?<pairs>[\s\S]*?)endbfchar/g;
const BF_CHAR_PAIR = /<(?<code>[0-9a-fA-F]+)>\s*<(?<text>[0-9a-fA-F\s]+)>/g;
const HEX_STRING = /<(?<hex>[0-9a-fA-F\s]*)>/g;
const FONT_RESOURCE = /\/(?<fontName>F\d+) (?<objectId>\d+) 0 R/g;
const TO_UNICODE = /\/ToUnicode (?<objectId>\d+) 0 R/;
const CONTENTS = /\/Contents (?<objectId>\d+) 0 R/g;
/** A font selection (`/F1 10 Tf`) or a text-showing operator (`[…] TJ`, `<…> Tj`). */
const TEXT_OPERATOR = /\/(?<fontName>F\d+)\s+[\d.]+\s+Tf|(?<operand>\[[^\]]*\]\s*TJ|<[0-9a-fA-F]*>\s*Tj)/g;

const PdfObjectGroupsSchema = z.object({ id: z.coerce.number(), body: z.string() });
const BfRangeGroupsSchema = z.object({ start: z.string(), targets: z.string() });
const BfCharBlockGroupsSchema = z.object({ pairs: z.string() });
const BfCharPairGroupsSchema = z.object({ code: z.string(), text: z.string() });
const HexGroupsSchema = z.object({ hex: z.string() });
const FontResourceGroupsSchema = z.object({ fontName: z.string(), objectId: z.coerce.number() });
const ObjectIdGroupsSchema = z.object({ objectId: z.coerce.number() });
const TextOperatorGroupsSchema = z.union([z.object({ fontName: z.string(), operand: z.undefined() }), z.object({ fontName: z.undefined(), operand: z.string() })]);

/** One indirect object of a PDF: its dictionary text and its (inflated) stream, if any. */
interface PdfObject {
	readonly dictionary: string;
	readonly stream: string | null;
}

/**
 * Collects a stream into one buffer.
 *
 * **How to use:** `const bytes = await readAll(renderer.render(report))`.
 * **Where to use:** tests of anything that returns a `Readable`.
 * **Design:** promise adapter over stream events.
 */
export function readAll(stream: Readable): Promise<Buffer> {
	return new Promise((resolve, reject) => {
		const chunks: Buffer[] = [];
		stream.on("data", (chunk: Buffer | string) => {
			chunks.push(isStringPrimitive(chunk) ? Buffer.from(chunk, "utf8") : chunk);
		});
		stream.on("end", () => {
			resolve(Buffer.concat(chunks));
		});
		stream.on("error", reject);
	});
}

/**
 * A stream's text, or the raw text when it does not inflate.
 *
 * **Design:** decoding helper (tolerates a stream PDFKit wrote uncompressed).
 */
function inflatedOrRaw(dictionary: string, raw: string): string {
	if (!dictionary.includes("/FlateDecode")) {
		return raw;
	}
	try {
		return inflateSync(Buffer.from(raw, "latin1")).toString("latin1");
	} catch {
		return raw;
	}
}

/**
 * Every `N 0 obj … endobj` of the file, with Flate streams inflated.
 *
 * **Design:** a regex scan — enough for PDFKit's output.
 */
function pdfObjects(pdf: Buffer): Map<number, PdfObject> {
	const objects = new Map<number, PdfObject>();
	for (const match of pdf.toString("latin1").matchAll(PDF_OBJECT)) {
		const { id, body } = PdfObjectGroupsSchema.parse(match.groups);
		const streamAt = body.indexOf("stream");
		if (streamAt === -1) {
			objects.set(id, { dictionary: body, stream: null });
		} else {
			const dictionary = body.slice(0, streamAt);
			const raw = body.slice(streamAt + "stream".length, body.lastIndexOf("endstream")).replace(/^\r?\n/, "");
			objects.set(id, { dictionary, stream: inflatedOrRaw(dictionary, raw) });
		}
	}
	return objects;
}

/**
 * UTF-16BE hex (as a CMap writes it) → text.
 *
 * **Design:** decoding helper.
 */
function decodeUtf16(hex: string): string {
	return Buffer.from(hex.replace(/\s+/g, ""), "hex").swap16().toString("utf16le");
}

/**
 * The hex digits of every `<…>` string in `text`, in order.
 *
 * **Design:** decoding helper.
 */
function hexStrings(text: string): string[] {
	return [...text.matchAll(HEX_STRING)].map((match) => HexGroupsSchema.parse(match.groups).hex);
}

/**
 * A `ToUnicode` CMap (as PDFKit writes it: `bfrange` with arrays, or `bfchar`) → code → text.
 *
 * **Design:** a regex scan of both CMap forms.
 */
function parseToUnicode(cmap: string): Map<number, string> {
	const map = new Map<number, string>();
	for (const range of cmap.matchAll(BF_RANGE)) {
		const { start, targets } = BfRangeGroupsSchema.parse(range.groups);
		const first = Number.parseInt(start, HEX_RADIX);
		hexStrings(targets).forEach((hex, offset) => {
			map.set(first + offset, decodeUtf16(hex));
		});
	}
	for (const block of cmap.matchAll(BF_CHAR_BLOCK)) {
		for (const pair of BfCharBlockGroupsSchema.parse(block.groups).pairs.matchAll(BF_CHAR_PAIR)) {
			const { code, text } = BfCharPairGroupsSchema.parse(pair.groups);
			map.set(Number.parseInt(code, HEX_RADIX), decodeUtf16(text));
		}
	}
	return map;
}

/**
 * Font resource name (`F1`) → its code-to-text map, or `null` for a standard (non-embedded) font.
 *
 * **Design:** decoding helper.
 */
function fontMaps(pdf: Buffer, objects: ReadonlyMap<number, PdfObject>): Map<string, Map<number, string> | null> {
	const fonts = new Map<string, Map<number, string> | null>();
	for (const match of pdf.toString("latin1").matchAll(FONT_RESOURCE)) {
		const { fontName, objectId } = FontResourceGroupsSchema.parse(match.groups);
		const toUnicode = ObjectIdGroupsSchema.safeParse(TO_UNICODE.exec(objects.get(objectId)?.dictionary ?? "")?.groups);
		const cmap = toUnicode.success ? objects.get(toUnicode.data.objectId)?.stream : undefined;
		fonts.set(fontName, cmap === undefined || cmap === null ? null : parseToUnicode(cmap));
	}
	return fonts;
}

/**
 * The text one text-showing operand draws in `font` (Latin-1 for a standard font).
 *
 * **Design:** decoding helper.
 */
function operandText(operand: string, font: ReadonlyMap<number, string> | null): string {
	const hex = hexStrings(operand).join("");
	if (font === null) {
		return Buffer.from(hex, "hex").toString("latin1");
	}
	return (hex.match(GLYPH_CODE) ?? []).map((code) => font.get(Number.parseInt(code, HEX_RADIX)) ?? REPLACEMENT_CHARACTER).join("");
}

/**
 * The text a PDF draws, one string per text-showing operator (`TJ` / `Tj`), in drawing order. Embedded (Type0) fonts
 * are decoded through their `ToUnicode` CMap — so a shaped Indic run reads in GLYPH order (e.g. the Devanagari i-sign
 * before its consonant), exactly as the glyphs were placed. Standard-font text is decoded as Latin-1.
 *
 * **How to use:** `expect(pdfTextRuns(await readAll(pdf)).join("\n")).toContain("Page 1 of 2")`.
 * **Where to use:** tests of PDF exports.
 * **Design:** pure reader.
 */
export function pdfTextRuns(pdf: Buffer): string[] {
	const objects = pdfObjects(pdf);
	const fonts = fontMaps(pdf, objects);
	const contentIds = new Set([...pdf.toString("latin1").matchAll(CONTENTS)].map((match) => ObjectIdGroupsSchema.parse(match.groups).objectId));
	const runs: string[] = [];
	for (const [id, object] of objects) {
		if (object.stream !== null && contentIds.has(id)) {
			let font: Map<number, string> | null = null;
			for (const match of object.stream.matchAll(TEXT_OPERATOR)) {
				const groups = TextOperatorGroupsSchema.parse(match.groups);
				if (groups.fontName === undefined) {
					runs.push(operandText(groups.operand, font));
				} else {
					font = fonts.get(groups.fontName) ?? null;
				}
			}
		}
	}
	return runs;
}

/**
 * Every file inside an XLSX (a zip), as text, by path (`xl/worksheets/sheet1.xml`, …).
 *
 * **How to use:** `xlsxParts(bytes).get("xl/worksheets/sheet1.xml")`.
 * **Where to use:** tests of XLSX exports (frozen panes, no formula cells).
 * **Design:** pure reader.
 */
export function xlsxParts(xlsx: Buffer): Map<string, string> {
	return new Map(Object.entries(unzipSync(new Uint8Array(xlsx))).map(([path, bytes]) => [path, strFromU8(bytes)]));
}
