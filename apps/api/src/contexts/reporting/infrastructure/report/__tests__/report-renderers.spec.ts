import { readFileSync } from "node:fs";

import { pdfTextRuns, readAll } from "@kit/reports/testing";
import { ANALYTICS_EXPORT_CONTENT_TYPES, AnalyticsExportFormatSchema, LIST_SLOT_INDEX } from "@workspace/shared";
import { create } from "fontkit";
import readXlsxFile from "read-excel-file/node";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { buildFixtureReport } from "../../../../../../e2e/support/analytics-report-fixture";
import { testReportFontLoader } from "../../../../../../e2e/support/report-fonts";
import { REPORT_FONT_FAMILIES } from "../fonts/noto-report-fonts";
import { REPORT_RENDERERS } from "../../../application/ports/reporting.tokens";
import { createDefaultReportRenderers, createReportRenderers, REPORT_RENDERERS_PROVIDER } from "../report-renderers";

/** Upper bound for a one-page report using all four font families (the full fonts weigh ~22 MB). */
const MAX_SUBSET_PDF_BYTES = 200_000;

const SheetDataSchema = z.array(z.object({ sheet: z.string(), data: z.array(z.array(z.union([z.string(), z.number(), z.boolean(), z.date(), z.null()]))) }));

/** The five report languages: English, Malay, Tamil, Simplified Chinese, Hindi. */
const MULTILINGUAL = {
	english: "Free coffee with any breakfast",
	malay: "Kopi percuma bersama sarapan",
	tamil: "தமிழ் காலை உணவு",
	chinese: "中文报告 早餐咖啡",
	hindi: "हिन्दी नाश्ता क्षत्रिय",
};

const renderers = createReportRenderers(testReportFontLoader());

function multilingualReport(): ReturnType<typeof buildFixtureReport> {
	return buildFixtureReport({
		subjectName: `${MULTILINGUAL.chinese} · ${MULTILINGUAL.tamil}`,
		tables: [
			{
				key: "rewards",
				title: "Rewards",
				columns: [
					{ header: "Reward", kind: "text" },
					{ header: "Claims", kind: "count" },
				],
				rows: Object.values(MULTILINGUAL).map((title, index) => [
					{ kind: "text", value: title },
					{ kind: "count", value: index + 1 },
				]),
			},
		],
	});
}

/** A text the way a shaped run reads back from a PDF: glyph by glyph, in visual order. */
function glyphOrder(familyKey: string, text: string): string {
	const family = REPORT_FONT_FAMILIES.find((candidate) => candidate.key === familyKey);
	const font = create(readFileSync(family?.files.regular.url ?? ""));
	if ("fonts" in font) throw new Error("expected a single font");
	return font
		.layout(text)
		.glyphs.map((glyph) => String.fromCodePoint(...glyph.codePoints))
		.join("");
}

describe("the API's export renderers", () => {
	it("cover every export format, each producing that format", () => {
		for (const format of AnalyticsExportFormatSchema.options) {
			expect(renderers.rendererFor(format).format).toBe(format);
			expect(ANALYTICS_EXPORT_CONTENT_TYPES[format].length).toBeGreaterThan(0);
		}
	});

	it("are provided under REPORT_RENDERERS without loading a font", () => {
		expect(REPORT_RENDERERS_PROVIDER.provide).toBe(REPORT_RENDERERS);
		expect(REPORT_RENDERERS_PROVIDER.useFactory).toBe(createDefaultReportRenderers);
		expect(createDefaultReportRenderers().rendererFor("csv").format).toBe("csv");
	});

	it("write money in the platform locale (RM) on the PDF", async () => {
		const text = pdfTextRuns(await readAll(renderers.rendererFor("pdf").render(buildFixtureReport()))).join("\n");

		expect(text).toMatch(/RM\s1,234\.50/u);
		expect(text).toContain("Currency: MYR");
	});
});

describe("every renderer, in all five report languages", () => {
	it("CSV keeps English, Malay, Tamil, Chinese and Hindi intact (UTF-8)", async () => {
		const csv = (await readAll(renderers.rendererFor("csv").render(multilingualReport()))).toString("utf8");

		for (const [index, title] of Object.values(MULTILINGUAL).entries()) {
			expect(csv).toContain(`${title},${String(index + 1)}\r\n`);
		}
	});

	it("XLSX keeps them intact as text cells", async () => {
		const sheets = SheetDataSchema.parse(await readXlsxFile(await readAll(renderers.rendererFor("xlsx").render(multilingualReport()))));

		expect(
			sheets
				.at(1)
				?.data.slice(1)
				.map((row) => row[LIST_SLOT_INDEX.first]),
		).toStrictEqual(Object.values(MULTILINGUAL));
	});

	it("PDF draws each script in its own font — the text reads back, shaped, with no replacement characters", async () => {
		const text = pdfTextRuns(await readAll(renderers.rendererFor("pdf").render(multilingualReport()))).join("\n");

		expect(text).toContain(MULTILINGUAL.english);
		expect(text).toContain(MULTILINGUAL.malay);
		expect(text).toContain("中文报告 早餐咖啡");
		// Tamil and Devanagari read back in glyph (visual) order — exactly the shaped runs fontkit produced.
		expect(text).toContain(glyphOrder("tamil", MULTILINGUAL.tamil));
		expect(text).toContain(glyphOrder("devanagari", MULTILINGUAL.hindi));
		expect(glyphOrder("devanagari", "हिन्दी")).toBe("िहन्दी");
		expect(text).not.toContain("?");
		expect(text).not.toContain(String.fromCodePoint(0xfffd));
	});

	it("keeps the PDF small: fonts are embedded as subsets", async () => {
		const pdf = await readAll(renderers.rendererFor("pdf").render(multilingualReport()));

		expect(pdf.length).toBeLessThan(MAX_SUBSET_PDF_BYTES);
	});
});
