// ============================================
// xlsx-report.renderer.ts — the XLSX format strategy (write-excel-file, streamed)
// ============================================
// A "Summary" sheet with the typed KPIs and the report's metadata, then one sheet per table. Every cell is typed —
// money and counts are numbers with a number format, percentages are fractions formatted `0.0%`, bucket starts are
// real dates showing the local day of the report's time zone — and the header row of each sheet is frozen. Text is
// written as shared strings, which a spreadsheet never evaluates as a formula.
//
// Design: Strategy (implements `ReportRenderer`); the library writes into a stream (`writtenStream` adapts it).

import type { Readable, Stream } from "node:stream";

import { wallClockDateInTimeZone } from "@kit/core/contracts";
import writeXlsxFile, { type Cell, type Row, type Sheet } from "write-excel-file/node";

import type { Report, ReportCell, ReportColumn, ReportCurrency, ReportTable, ReportUnit } from "../report";
import { formatRange, formatTimestampUtc, minorToMajor, REPORT_INTERVAL_LABELS } from "../report-format";
import type { ReportRenderer } from "../report-renderer";
import { writtenStream } from "../report-stream";

/** Excel number formats of each typed cell. */
export const XLSX_MONEY_FORMAT = "#,##0.00";
export const XLSX_COUNT_FORMAT = "#,##0";
export const XLSX_PERCENT_FORMAT = "0.0%";
export const XLSX_DATE_FORMAT = "yyyy-mm-dd";

/** Name of the KPI sheet (the first sheet). */
export const XLSX_SUMMARY_SHEET_NAME = "Summary";

/** Excel's limit on a sheet name. */
const MAX_SHEET_NAME_LENGTH = 31;

/** Header rows frozen at the top of every sheet (the column headers stay visible while scrolling). */
const FROZEN_HEADER_ROWS = 1;

/** Column width (characters) of a text column, and of every other column. */
const TEXT_COLUMN_WIDTH = 32;
const VALUE_COLUMN_WIDTH = 16;

/** Excel stores a percentage as a fraction (12.5 % = 0.125). */
const PERCENT_TO_FRACTION = 100;

/**
 * A bold header cell.
 *
 * **Design:** cell factory.
 */
function header(value: string): Cell {
	return { value, type: String, fontWeight: "bold" };
}

/**
 * A value in its unit as a typed number cell (money in major units, a percentage as a fraction).
 *
 * **Design:** exhaustive switch over {@link ReportUnit}.
 */
function unitCell(value: number, unit: ReportUnit, currency: ReportCurrency): Cell {
	switch (unit) {
		case "money":
			return { type: Number, value: minorToMajor(value, currency), format: XLSX_MONEY_FORMAT };
		case "count":
			return { type: Number, value, format: XLSX_COUNT_FORMAT };
		case "percent":
			return { type: Number, value: value / PERCENT_TO_FRACTION, format: XLSX_PERCENT_FORMAT };
	}
}

/**
 * A table header naming the currency of a money column.
 *
 * **Design:** query.
 */
function headerOf(column: ReportColumn, currency: ReportCurrency): string {
	return column.kind === "money" ? `${column.header} (${currency.code})` : column.header;
}

/**
 * One typed cell.
 *
 * **Design:** exhaustive switch over the cell kinds.
 */
function cellOf(cell: ReportCell, report: Report): Cell {
	switch (cell.kind) {
		case "text":
			return { type: String, value: cell.value };
		case "count":
			return unitCell(cell.value, "count", report.currency);
		case "money":
			return unitCell(cell.minor, "money", report.currency);
		case "percent":
			return unitCell(cell.value, "percent", report.currency);
		case "date":
			return { type: Date, value: wallClockDateInTimeZone(cell.epochMs, report.range.timeZone), format: XLSX_DATE_FORMAT };
		case "boolean":
			return { type: Boolean, value: cell.value };
	}
}

/**
 * The KPI sheet: one typed row per KPI, then the report metadata.
 *
 * **Design:** sheet builder.
 */
function summarySheet(report: Report): Sheet<Stream> {
	const { currency, range } = report;
	const kpiRows: Row[] = report.kpis.map((kpi) => [
		{ type: String, value: kpi.unit === "money" ? `${kpi.label} (${currency.code})` : kpi.label },
		unitCell(kpi.comparison.value, kpi.unit, currency),
		unitCell(kpi.comparison.previous, kpi.unit, currency),
		unitCell(kpi.comparison.change, kpi.unit, currency),
		kpi.comparison.changePercent === null ? null : { type: Number, value: kpi.comparison.changePercent / PERCENT_TO_FRACTION, format: XLSX_PERCENT_FORMAT },
	]);
	const metadata: [string, string][] = [
		["Report", `${report.brand} — ${report.title}`],
		["Subject", report.subjectName],
		["Range", formatRange(range)],
		["Time zone", range.timeZone],
		["Interval", REPORT_INTERVAL_LABELS[range.interval]],
		["Currency", currency.code],
		["Generated at", formatTimestampUtc(report.generatedAt)],
	];
	return {
		sheet: XLSX_SUMMARY_SHEET_NAME,
		stickyRowsCount: FROZEN_HEADER_ROWS,
		columns: [{ width: TEXT_COLUMN_WIDTH }, { width: VALUE_COLUMN_WIDTH }, { width: VALUE_COLUMN_WIDTH }, { width: VALUE_COLUMN_WIDTH }, { width: VALUE_COLUMN_WIDTH }],
		data: [
			[header("Metric"), header("Value"), header("Previous period"), header("Change"), header("Change %")],
			...kpiRows,
			[],
			...metadata.map(([label, value]): Row => [header(label), { type: String, value }]),
		],
	};
}

/**
 * One table as a sheet (name cut to Excel's 31-character limit).
 *
 * **Design:** sheet builder.
 */
function tableSheet(table: ReportTable, report: Report): Sheet<Stream> {
	return {
		sheet: table.title.slice(0, MAX_SHEET_NAME_LENGTH),
		stickyRowsCount: FROZEN_HEADER_ROWS,
		columns: table.columns.map((column) => ({ width: column.kind === "text" ? TEXT_COLUMN_WIDTH : VALUE_COLUMN_WIDTH })),
		data: [table.columns.map((column) => header(headerOf(column, report.currency))), ...table.rows.map((row): Row => row.map((cell) => cellOf(cell, report)))],
	};
}

/**
 * The XLSX export.
 *
 * **How to use:** `new XlsxReportRenderer().render(report)`.
 * **Where to use:** register it in a report renderer registry under `xlsx`.
 * **Design:** Strategy; stateless.
 */
export class XlsxReportRenderer implements ReportRenderer<"xlsx"> {
	public readonly format = "xlsx";

	/**
	 * The report as a streamed workbook.
	 *
	 * **How to use:** `reply.send(renderer.render(report))`.
	 * **Where to use:** an export use case.
	 * **Design:** builds the sheets, then adapts the library's stream writer.
	 */
	public render(report: Report): Readable {
		const sheets: Sheet<Stream>[] = [summarySheet(report), ...report.tables.map((table) => tableSheet(table, report))];
		return writtenStream(async (output): Promise<void> => {
			await writeXlsxFile(sheets).toStream(output);
		});
	}
}
