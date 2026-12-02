import { Readable, type Writable } from "node:stream";

import PDFDocument from "pdfkit";
import { describe, expect, it } from "vitest";

import { buildFixtureReport, FIXTURE_WEEK_START } from "../../../../../../../e2e/support/analytics-report-fixture";
import { pdfTextRuns, readAll } from "../../../../../../../e2e/support/report-files";
import { testReportFontLoader, testReportFontRegistry } from "../../../../../../../e2e/support/report-fonts";
import type { AnalyticsReportCell, AnalyticsReportTable } from "../../../../application/reports/analytics-report";
import { PdfAnalyticsReportRenderer } from "../pdf-analytics-report.renderer";
import { PdfText, type PdfTextStyle } from "../pdf-text";
import { forwardedStream, writtenStream } from "../report-stream";

const DAY_MS = 86_400_000;
/** More rows than one A4 page holds, so the table continues on the next page. */
const LONG_TABLE_ROWS = 120;
/** More points than a line chart marks, so it draws the line alone. */
const UNMARKED_POINTS = 60;
const STYLE: PdfTextStyle = { size: 10, weight: "regular", color: "#000000" };

/** A table of `count` rows: a store name and its bills. */
function longTable(count: number): AnalyticsReportTable {
	return {
		key: "stores",
		title: "Sales by store",
		columns: [
			{ header: "Store", kind: "text" },
			{ header: "Bills", kind: "count" },
		],
		rows: Array.from({ length: count }, (_unused, index): AnalyticsReportCell[] => [
			{ kind: "text", value: `Store ${String(index + 1)}` },
			{ kind: "count", value: index },
		]),
	};
}

async function pdfText(report: ReturnType<typeof buildFixtureReport>): Promise<string> {
	return pdfTextRuns(await readAll(new PdfAnalyticsReportRenderer(testReportFontLoader()).render(report))).join("\n");
}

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
	const text = new PdfText(new PDFDocument(), testReportFontRegistry());

	it("draws a line with no box at its own width, and cuts text that cannot fit even one character to an ellipsis", () => {
		expect((): void => {
			text.draw("Free coffee", 0, 0, STYLE);
		}).not.toThrow();
		expect(text.fit("Free coffee", 0, STYLE)).toBe("…");
		expect(text.fit("Free coffee", text.width("Free coffee", STYLE.size, STYLE.weight), STYLE)).toBe("Free coffee");
	});
});

describe("report streams", () => {
	it("fails an export stream with the error its document emits", async () => {
		const failure = new Error("pdf broke");
		const source = new Readable({ read: (): void => undefined });
		const output = forwardedStream(source);
		const failed = new Promise<Error>((resolve) => {
			output.on("error", resolve);
		});

		source.destroy(failure);

		await expect(failed).resolves.toBe(failure);
	});

	it("carries what a writer writes, and fails with the error a rejected write gives", async () => {
		const failure = new Error("xlsx broke");
		const written = writtenStream(async (output: Writable): Promise<void> => {
			output.end("bytes");
			return Promise.resolve();
		});
		const failed = writtenStream((): Promise<void> => Promise.reject(failure));
		const failedWith = new Promise<Error>((resolve) => {
			failed.on("error", resolve);
		});

		await expect(readAll(written)).resolves.toStrictEqual(Buffer.from("bytes"));
		await expect(failedWith).resolves.toBe(failure);
	});
});
