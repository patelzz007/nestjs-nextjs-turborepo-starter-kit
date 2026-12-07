import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

import { REPORT_FONT_WEIGHTS, reportFontName } from "@kit/reports/pdf";
import { create } from "fontkit";
import { describe, expect, it } from "vitest";

import { testReportFontRegistry } from "../../../../../../../e2e/support/report-fonts";
import { REPORT_FONT_FAMILIES } from "../noto-report-fonts";

describe("the bundled Noto report fonts", () => {
	it("are the exact files recorded in the table (SHA-256), each with its SIL OFL licence", () => {
		for (const family of REPORT_FONT_FAMILIES) {
			expect(readFileSync(family.licenceUrl, "utf8")).toContain("SIL Open Font License, Version 1.1");
			for (const weight of REPORT_FONT_WEIGHTS) {
				const file = family.files[weight];
				expect(createHash("sha256").update(readFileSync(file.url)).digest("hex"), file.url.href).toBe(file.sha256);
			}
		}
	});

	it("shape Tamil and Devanagari correctly (OpenType reordering, conjuncts, ligatures)", () => {
		const glyphNames = (familyKey: string, text: string): string[] => {
			const family = REPORT_FONT_FAMILIES.find((candidate) => candidate.key === familyKey);
			const font = create(readFileSync(family?.files.regular.url ?? ""));
			if ("fonts" in font) throw new Error("expected a single font");
			return font.layout(text).glyphs.map((glyph) => glyph.name);
		};
		// தமிழ்: ழ + pulli form one glyph.
		expect(glyphNames("tamil", "தமிழ்")).toStrictEqual(["tatamil", "matamil", "ivowelsigntamil", "lllaprehalftamil"]);
		// கொ: the two-part vowel splits around the consonant (e-sign BEFORE, aa-sign after).
		expect(glyphNames("tamil", "கொ")).toStrictEqual(["evowelsigntamil", "katamil", "aavowelsigntamil"]);
		// हिन्दी: the i-sign is reordered before ह, न् takes its half form.
		expect(glyphNames("devanagari", "हिन्दी")).toStrictEqual(["uni093F.03", "uni0939", "uni0928094D", "uni0926", "uni0940"]);
		// क्षत्रिय: the क्ष and त्र conjuncts, the i-sign before त्र.
		expect(glyphNames("devanagari", "क्षत्रिय")).toStrictEqual(["uni0915094D0937", "uni093F.04", "uni0924094D0930", "uni092F"]);
	});

	it("load through the kit's registry as a regular and a bold face per family, and segment the five report languages", () => {
		expect(
			testReportFontRegistry()
				.allFaces()
				.map((face) => face.name),
		).toStrictEqual(REPORT_FONT_FAMILIES.flatMap((family) => REPORT_FONT_WEIGHTS.map((weight) => reportFontName(family.key, weight))));
		expect(testReportFontRegistry().segment("Bahasa Melayu · 中文 · தமிழ் · हिन्दी")).toStrictEqual([
			{ text: "Bahasa Melayu · ", fontKey: "latin" },
			{ text: "中文 · ", fontKey: "han" },
			{ text: "தமிழ் · ", fontKey: "tamil" },
			{ text: "हिन्दी", fontKey: "devanagari" },
		]);
	});
});
