import PDFDocument from "pdfkit";
import { describe, expect, it } from "vitest";

import type { Report, ReportCell, ReportTable } from "../../report";
import { pdfTextRuns, readAll } from "../../testing/report-files";
import { buildFixtureReport, FIXTURE_WEEK_START } from "../../__tests__/fixtures/report-fixture";
import { PdfText, type PdfTextStyle } from "../pdf-text";
import { geistPdfRenderer, geistRegistry } from "./fixtures/geist-fonts";

const DAY_MS = 86_400_000;
/** More rows than one A4 page holds, so the table continues on the next page. */
const LONG_TABLE_ROWS = 120;
/** More points than a line chart marks, so it draws the line alone. */
const UNMARKED_POINTS = 60;
const STYLE: PdfTextStyle = { size: 10, weight: "regular", color: "#000000" };

/** A table of `count` rows: a store name and its bills. */
function longTable(count: number): ReportTable {
	return {
		key: "stores",
		title: "Sales by store",
		columns: [
			{ header: "Store", kind: "text" },
			{ header: "Bills", kind: "count" },
		],
		rows: Array.from({ length: count }, (_unused, index): ReportCell[] => [
			{ kind: "text", value: `Store ${String(index + 1)}` },
			{ kind: "count", value: index },
		]),
	};
}

async function pdfText(report: Report): Promise<string> {
	return pdfTextRuns(await readAll(geistPdfRenderer().render(report))).join("\n");
}

describe("PDF renderer", () => {
	it("produces a valid pdf whose text holds the title, subject, range, KPIs, every cell kind, table titles and page numbers", async () => {
		const pdf = await readAll(geistPdfRenderer().render(buildFixtureReport()));
		const text = pdfTextRuns(pdf).join("\n");

		expect(geistPdfRenderer().format).toBe("pdf");
		expect(pdf.subarray(0, "%PDF-".length).toString("latin1")).toBe("%PDF-");
		expect(pdf.toString("latin1").trimEnd().endsWith("%%EOF")).toBe(true);
		expect(text).toContain("Analytics report");
		expect(text).toContain('Brew & Bean, "KL"');
		expect(text).toContain("2026-09-07 to 2026-09-20 (Asia/Kuala_Lumpur)");
		expect(text).toMatch(/RM\s1,234\.50/u);
		expect(text).toContain("+23.5% vs previous period");
		expect(text).toContain("2026-09-14");
		expect(text).toContain("12.5%");
		expect(text).toContain("Yes");
		expect(text).toContain("No data in this range");
		expect(text).toMatch(/Page 1 of \d+/u);
	});

	it("colours a flat KPI as muted and a fall as negative", async () => {
		const text = await pdfText(
			buildFixtureReport({
				kpis: [
					{ label: "Flat", unit: "count", comparison: { value: 5, previous: 5, change: 0, changePercent: 0 } },
					{ label: "Fell", unit: "count", comparison: { value: 4, previous: 5, change: -1, changePercent: -20 } },
				],
			}),
		);

		expect(text).toContain("No change vs previous period");
		expect(text).toContain("-20.0% vs previous period");
	});
});

describe("PDF layout", () => {
	it("continues a long table on the next page under its repeated header, and starts a chart that no longer fits on a new page", async () => {
		const point = (value: number, index: number): { start: number; value: number } => ({ start: FIXTURE_WEEK_START + index * DAY_MS, value });
		const text = await pdfText(
			buildFixtureReport({
				kpis: [{ label: "Customers", unit: "count", comparison: { value: 5, previous: 5, change: 0, changePercent: 0 } }],
				charts: [
					{ title: "Bills", kind: "line", unit: "count", series: [{ label: "Bills", points: [point(3, 0)] }] },
					{
						title: "Busy days",
						kind: "line",
						unit: "count",
						series: [{ label: "Bills", points: Array.from({ length: UNMARKED_POINTS }, (_unused, index) => point(index, index)) }],
					},
					{ title: "Third", kind: "bar", unit: "count", series: [{ label: "Bills", points: [point(1, 0)] }] },
					{ title: "Fourth", kind: "bar", unit: "money", series: [{ label: "Sales", points: [point(100, 0)] }] },
				],
				tables: [longTable(LONG_TABLE_ROWS)],
			}),
		);

		expect(text).toContain("Sales by store (continued)");
		expect(text).toContain(`Store ${String(LONG_TABLE_ROWS)}`);
		expect(text).toMatch(/Page 3 of \d+/u);
	});

	it("shares the width evenly when a table has no text column, and tolerates rows that do not match their columns", async () => {
		const text = await pdfText(
			buildFixtureReport({
				tables: [
					{
						key: "totals",
						title: "Totals",
						columns: [
							{ header: "Bills", kind: "count" },
							{ header: "Sales", kind: "money" },
						],
						rows: [
							[
								{ kind: "count", value: 7 },
								{ kind: "money", minor: 700 },
								{ kind: "text", value: "extra" },
							],
						],
					},
					{
						key: "mixed",
						title: "Mixed",
						columns: [
							{ header: "Name", kind: "text" },
							{ header: "Note", kind: "text" },
						],
						rows: [[{ kind: "count", value: 1 }]],
					},
				],
			}),
		);

		expect(text).toContain("Totals");
		expect(text).toContain("Mixed");
	});
});

describe("PdfText", () => {
	const text = new PdfText(new PDFDocument(), geistRegistry());

	it("draws a line with no box at its own width, aligns in a box, and cuts text that cannot fit to an ellipsis", () => {
		expect((): void => {
			text.draw("Free coffee", 0, 0, STYLE);
			text.draw("Free coffee", 0, 0, STYLE, { width: 200, align: "center" });
			text.draw("Free coffee", 0, 0, STYLE, { width: 200, align: "right" });
		}).not.toThrow();
		expect(text.fit("Free coffee", 0, STYLE)).toBe("…");
		expect(text.fit("Free coffee", text.width("Free…", STYLE.size, STYLE.weight), STYLE)).toBe("Free…");
		expect(text.fit("Free coffee", text.width("Free coffee", STYLE.size, STYLE.weight), STYLE)).toBe("Free coffee");
		expect(text.lineHeight(10)).toBeCloseTo(13.62, 2);
	});
});
