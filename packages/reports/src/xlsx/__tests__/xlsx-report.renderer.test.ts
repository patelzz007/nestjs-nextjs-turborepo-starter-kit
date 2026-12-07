import readXlsxFile from "read-excel-file/node";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { readAll, xlsxParts } from "../../testing/report-files";
import { buildFixtureReport } from "../../__tests__/fixtures/report-fixture";
import { XLSX_SUMMARY_SHEET_NAME, XlsxReportRenderer } from "../xlsx-report.renderer";

const SheetDataSchema = z.array(z.object({ sheet: z.string(), data: z.array(z.array(z.union([z.string(), z.number(), z.boolean(), z.date(), z.null()]))) }));

function render(): Promise<Buffer> {
	return readAll(new XlsxReportRenderer().render(buildFixtureReport()));
}

describe("XLSX renderer", () => {
	it("produces xlsx: a Summary sheet then one sheet per table", async () => {
		const sheets = SheetDataSchema.parse(await readXlsxFile(await render()));

		expect(new XlsxReportRenderer().format).toBe("xlsx");
		expect(sheets.map((sheet) => sheet.sheet)).toStrictEqual([XLSX_SUMMARY_SHEET_NAME, "Activity over time", "Sales by store"]);
	});

	it("parses back with typed cells: money in major units, percentages as fractions, real dates, booleans, text never a formula", async () => {
		const sheets = SheetDataSchema.parse(await readXlsxFile(await render()));
		const summary = sheets.at(0)?.data ?? [];
		const series = sheets.at(1)?.data ?? [];

		expect(summary.at(0)).toStrictEqual(["Metric", "Value", "Previous period", "Change", "Change %"]);
		expect(summary.at(1)).toStrictEqual(["Sales (MYR)", 1234.5, 1000, 234.5, 0.235]);
		expect(summary.at(2)).toStrictEqual(["Bills", 42, 0, 42, null]);
		expect(summary.at(3)).toStrictEqual(["Conversion rate", 0.625, 0.7, -0.075, -0.107]);
		expect(summary).toContainEqual(["Currency", "MYR", null, null, null]);
		expect(series.at(0)).toStrictEqual(["Period start", "Partial period", "Sales (MYR)", "Bills", "Conversion", "Reward"]);
		expect(series.at(1)).toStrictEqual([new Date(Date.UTC(2026, 8, 7)), false, 800, 30, 0.125, '=HYPERLINK("http://evil.example","click")']);
	});

	it("freezes the header row of every sheet and stores text as shared strings (no formula cells)", async () => {
		const parts = xlsxParts(await render());
		const sheetXml = [...parts.entries()].filter(([path]) => path.startsWith("xl/worksheets/sheet")).map(([, xml]) => xml);

		expect(sheetXml).toHaveLength(3);
		for (const xml of sheetXml) {
			expect(xml).toMatch(/<pane[^>]*ySplit="1"[^>]*state="frozen"/);
			expect(xml).not.toContain("<f>");
		}
	});
});
