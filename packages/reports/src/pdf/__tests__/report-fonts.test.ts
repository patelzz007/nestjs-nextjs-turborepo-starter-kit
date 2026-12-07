import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { ReportFontInvalidError, ReportFontLoader, ReportFontMissingError, ReportFontRegistry, reportFontName } from "../report-font-registry";
import { codePointOf, FALLBACK_FONT_KEY, familyForCodePoint, segmentByScript, type ReportFontFamily } from "../report-fonts";
import { GEIST_FAMILY } from "./fixtures/geist-fonts";

/** Script ranges only (no files are read by segmentation). */
const SCRIPT_FAMILIES: readonly ReportFontFamily[] = [
	GEIST_FAMILY,
	{ ...GEIST_FAMILY, key: "tamil", ranges: [{ first: 0x0b80, last: 0x0bff }] },
	{ ...GEIST_FAMILY, key: "devanagari", ranges: [{ first: 0x0900, last: 0x097f }] },
	{
		...GEIST_FAMILY,
		key: "han",
		ranges: [
			{ first: 0x3000, last: 0x303f },
			{ first: 0x4e00, last: 0x9fff },
		],
	},
];

/** `text` segmented with the script families' ranges; `canDraw` stands in for glyph coverage. */
function segment(text: string, canDraw: (fontKey: string, codePoint: number) => boolean = (): boolean => true): [string, string][] {
	return segmentByScript(text, (codePoint) => familyForCodePoint(SCRIPT_FAMILIES, codePoint), canDraw).map((run) => [run.fontKey, run.text]);
}

describe("codePointOf", () => {
	it("reads a surrogate pair as one code point, and refuses an empty string", () => {
		expect(codePointOf("𠀀")).toBe(0x20000);
		expect(() => codePointOf("")).toThrow();
	});
});

describe("familyForCodePoint", () => {
	it("maps each script's code points to its family, other letters to the fallback, punctuation to none", () => {
		const of = (character: string): string | undefined => familyForCodePoint(SCRIPT_FAMILIES, codePointOf(character));
		expect([of("த"), of("ि"), of("ह"), of("中"), of("。"), of("A"), of("é"), of(" "), of("1"), of("—"), of("‍")]).toStrictEqual([
			"tamil",
			"devanagari",
			"devanagari",
			"han",
			"han",
			FALLBACK_FONT_KEY,
			FALLBACK_FONT_KEY,
			undefined,
			undefined,
			undefined,
			undefined,
		]);
	});
});

describe("segmentByScript", () => {
	it("splits mixed-script text into one run per script, keeping spaces and punctuation with the run around them", () => {
		expect(segment("Kedai 中文报告 தமிழ் हिन्दी!")).toStrictEqual([
			["latin", "Kedai "],
			["han", "中文报告 "],
			["tamil", "தமிழ் "],
			["devanagari", "हिन्दी!"],
		]);
	});

	it("never splits a cluster: vowel signs, virama and joiners stay with their consonant", () => {
		expect(segment("क्ष‍त्रिय")).toStrictEqual([["devanagari", "क्ष‍त्रिय"]]);
		expect(segment("கொ")).toStrictEqual([["tamil", "கொ"]]);
	});

	it("gives leading neutrals to the first script run, and a neutral the current font cannot draw to the fallback", () => {
		expect(segment("2026 年报")).toStrictEqual([["han", "2026 年报"]]);
		expect(segment("தமிழ் → x", (fontKey, codePoint) => fontKey !== "tamil" || codePoint !== codePointOf("→"))).toStrictEqual([
			["tamil", "தமிழ் "],
			["latin", "→ x"],
		]);
		expect(segment("123")).toStrictEqual([["latin", "123"]]);
	});

	it("keeps an all-Latin string in one fallback run, and an empty string in none", () => {
		expect(segment("Jualan bulan ini: RM 1,234.50")).toStrictEqual([["latin", "Jualan bulan ini: RM 1,234.50"]]);
		expect(segment("")).toStrictEqual([]);
	});
});

describe("ReportFontRegistry", () => {
	let directory = "";

	beforeEach(() => {
		directory = mkdtempSync(join(tmpdir(), "kit-report-fonts-"));
	});

	afterEach(() => {
		rmSync(directory, { recursive: true, force: true });
	});

	/** Geist with every file copied into the temp directory (so a test can break one copy). */
	function copiedGeist(): ReportFontFamily {
		const copy = (url: URL): URL => {
			const target = join(directory, basename(fileURLToPath(url)));
			copyFileSync(url, target);
			return pathToFileURL(target);
		};
		return {
			...GEIST_FAMILY,
			licenceUrl: copy(GEIST_FAMILY.licenceUrl),
			files: {
				regular: { ...GEIST_FAMILY.files.regular, url: copy(GEIST_FAMILY.files.regular.url) },
				bold: { ...GEIST_FAMILY.files.bold, url: copy(GEIST_FAMILY.files.bold.url) },
			},
		};
	}

	it("loads a regular and a bold face per family under stable PDFKit names, and segments with the font's real coverage", () => {
		const registry = new ReportFontRegistry([GEIST_FAMILY]);

		expect(registry.allFaces().map((face) => face.name)).toStrictEqual([reportFontName(FALLBACK_FONT_KEY, "regular"), reportFontName(FALLBACK_FONT_KEY, "bold")]);
		expect(registry.segment("Sales: RM 1,234")).toStrictEqual([{ text: "Sales: RM 1,234", fontKey: FALLBACK_FONT_KEY }]);
	});

	it("needs a fallback family", () => {
		expect(() => new ReportFontRegistry([{ ...GEIST_FAMILY, key: "other" }])).toThrow(ReportFontInvalidError);
	});

	it("refuses a missing licence or font file, naming it", () => {
		expect(() => new ReportFontRegistry([{ ...GEIST_FAMILY, licenceUrl: pathToFileURL(join(directory, "OFL.txt")) }])).toThrow(ReportFontMissingError);
		const family = copiedGeist();
		rmSync(family.files.bold.url);
		expect(() => new ReportFontRegistry([family])).toThrow(/Geist_700Bold\.ttf/u);
	});

	it("refuses a file that is not a font, not the expected family, a collection, or one that cannot draw its sample text", () => {
		const garbage = copiedGeist();
		writeFileSync(garbage.files.regular.url, "not a font");
		expect(() => new ReportFontRegistry([garbage])).toThrow(ReportFontInvalidError);

		expect(() => new ReportFontRegistry([{ ...GEIST_FAMILY, familyName: "Noto Sans" }])).toThrow(/family "Geist", expected "Noto Sans"/u);

		const collection = copiedGeist();
		// The 12-byte header of an empty TrueType collection (`ttcf`, version 1.0, no fonts).
		writeFileSync(collection.files.bold.url, Buffer.from("74746366000100000000000000", "hex"));
		expect(() => new ReportFontRegistry([collection])).toThrow(/a font collection/u);

		expect(() => new ReportFontRegistry([{ ...GEIST_FAMILY, sampleText: "Aa 中" }])).toThrow(/no glyph for 中/u);
		expect(readFileSync(GEIST_FAMILY.licenceUrl, "utf8")).toContain("SIL Open Font License");
	});
});

describe("ReportFontLoader", () => {
	it("loads nothing when built, and a fresh validated registry on every load", () => {
		const loader = new ReportFontLoader([GEIST_FAMILY]);
		const first = loader.load();
		const second = loader.load();

		// Identity, not `not.toBe`: a failed-match hint would deep-compare parsed font data.
		expect(first === second).toBe(false);
		expect(first.allFaces().map((face) => face.name)).toStrictEqual(second.allFaces().map((face) => face.name));
	});

	it("fails the load, not the construction, when a file is missing", () => {
		const loader = new ReportFontLoader([{ ...GEIST_FAMILY, licenceUrl: new URL("file:///missing/licence.txt") }]);

		expect(() => loader.load()).toThrow(ReportFontMissingError);
	});
});
