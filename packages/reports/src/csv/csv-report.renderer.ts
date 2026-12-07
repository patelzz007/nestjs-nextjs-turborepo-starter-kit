// ============================================
// csv-report.renderer.ts — the CSV format strategy (RFC 4180, UTF-8 with BOM, CRLF)
// ============================================
// One file, sections one after another separated by an empty record: report metadata, the KPI summary, then every
// table with its title and header row. Money is a fixed-decimal amount in major units (the header names the currency),
// dates are calendar dates in the report's time zone, and text cells are protected against formula injection.
//
// Design: Strategy (implements `ReportRenderer`); locale-free by construction (a CSV is read by machines and
// spreadsheets, so "1234.50", never "1,234.50"); records are produced lazily by a generator (streamed, constant memory).

import { Readable } from "node:stream";

import { localDateInTimeZone } from "@kit/core/contracts";

import type { Report, ReportCell, ReportColumn, ReportCurrency, ReportUnit } from "../report";
import { formatRange, formatTimestampUtc, minorToDecimalString, REPORT_INTERVAL_LABELS } from "../report-format";
import type { ReportRenderer } from "../report-renderer";

/** UTF-8 byte-order mark: makes Excel open the file as UTF-8 (otherwise "Café" turns into mojibake). */
export const CSV_UTF8_BOM = "﻿";

/** RFC 4180 record separator. */
const CSV_LINE_BREAK = "\r\n";

/** A field containing any of these must be quoted (RFC 4180 §2.6). */
const CSV_NEEDS_QUOTING = /[",\r\n]/;

/**
 * A spreadsheet treats a cell starting with one of these as a formula (CSV injection, OWASP). Text cells that start
 * with one are prefixed with `'`, so a title like `=HYPERLINK(…)` is shown as text, never evaluated.
 */
const FORMULA_TRIGGER = /^[=+\-@\t\r]/;

/** Prefix that turns a would-be formula into plain text. */
const FORMULA_ESCAPE_PREFIX = "'";

/** Decimal places of a percentage cell. */
const PERCENT_DECIMALS = 1;

/**
 * Neutralises a spreadsheet formula at the start of a TEXT cell (numbers the renderer writes are never prefixed).
 *
 * **How to use:** `protectFromFormula(userTypedTitle)`.
 * **Where to use:** every user-controlled string written to a CSV.
 * **Design:** pure function (security control, OWASP CSV injection).
 */
export function protectFromFormula(value: string): string {
	return FORMULA_TRIGGER.test(value) ? `${FORMULA_ESCAPE_PREFIX}${value}` : value;
}

/**
 * RFC 4180 field: quoted (with `"` doubled) when it contains a quote, a comma, CR or LF.
 *
 * **How to use:** `escapeCsvField(value)`.
 * **Where to use:** every field of a CSV record ({@link csvRecord} does it).
 * **Design:** pure function.
 */
export function escapeCsvField(value: string): string {
	return CSV_NEEDS_QUOTING.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}

/**
 * One RFC 4180 record (CRLF-terminated).
 *
 * **How to use:** `csvRecord(["Store", "Sales"])`.
 * **Where to use:** building CSV output line by line.
 * **Design:** pure function.
 */
export function csvRecord(fields: readonly string[]): string {
	return `${fields.map(escapeCsvField).join(",")}${CSV_LINE_BREAK}`;
}

/**
 * A number in its unit, locale-free (money as a fixed-decimal major-unit amount).
 *
 * **Design:** exhaustive switch over {@link ReportUnit}.
 */
function unitValue(value: number, unit: ReportUnit, currency: ReportCurrency): string {
	switch (unit) {
		case "money":
			return minorToDecimalString(value, currency);
		case "count":
			return String(value);
		case "percent":
			return value.toFixed(PERCENT_DECIMALS);
	}
}

/**
 * A KPI label naming its unit: "Sales (MYR)", "Conversion rate (%)", "Bills".
 *
 * **Design:** exhaustive switch over {@link ReportUnit}.
 */
function kpiLabel(label: string, unit: ReportUnit, currency: ReportCurrency): string {
	switch (unit) {
		case "money":
			return `${label} (${currency.code})`;
		case "percent":
			return `${label} (%)`;
		case "count":
			return label;
	}
}

/**
 * A table header naming its unit, so a bare number is never ambiguous: "Sales (MYR)", "Conversion (%)".
 *
 * **Design:** exhaustive switch over the cell kinds.
 */
function headerOf(column: ReportColumn, currency: ReportCurrency): string {
	switch (column.kind) {
		case "money":
			return `${column.header} (${currency.code})`;
		case "percent":
			return `${column.header} (%)`;
		case "date":
		case "text":
		case "count":
		case "boolean":
			return column.header;
	}
}

/**
 * One cell, locale-free.
 *
 * **Design:** exhaustive switch over the cell kinds.
 */
function cellValue(cell: ReportCell, report: Report): string {
	switch (cell.kind) {
		case "text":
			return protectFromFormula(cell.value);
		case "count":
			return String(cell.value);
		case "money":
			return minorToDecimalString(cell.minor, report.currency);
		case "percent":
			return cell.value.toFixed(PERCENT_DECIMALS);
		case "date":
			return localDateInTimeZone(cell.epochMs, report.range.timeZone);
		case "boolean":
			return cell.value ? "yes" : "no";
	}
}

/**
 * One record as UTF-8 bytes.
 *
 * **Design:** encoding helper.
 */
function encode(fields: readonly string[]): Buffer {
	return Buffer.from(csvRecord(fields), "utf8");
}

/**
 * Every record of the file, lazily.
 *
 * **Design:** generator (the stream pulls one record at a time).
 */
function* records(report: Report): Generator<Buffer> {
	const { currency, range } = report;
	yield Buffer.from(CSV_UTF8_BOM, "utf8");
	yield encode([protectFromFormula(`${report.brand} — ${report.title}`)]);
	yield encode(["Subject", protectFromFormula(report.subjectName)]);
	yield encode(["Range", formatRange(range)]);
	yield encode(["Time zone", range.timeZone]);
	yield encode(["Interval", REPORT_INTERVAL_LABELS[range.interval]]);
	yield encode(["Currency", currency.code]);
	yield encode(["Generated at", formatTimestampUtc(report.generatedAt)]);
	yield encode([]);
	yield encode(["Summary"]);
	yield encode(["Metric", "Value", "Previous period", "Change", "Change (%)"]);
	for (const kpi of report.kpis) {
		const { comparison, unit } = kpi;
		yield encode([
			kpiLabel(kpi.label, unit, currency),
			unitValue(comparison.value, unit, currency),
			unitValue(comparison.previous, unit, currency),
			unitValue(comparison.change, unit, currency),
			comparison.changePercent === null ? "" : comparison.changePercent.toFixed(PERCENT_DECIMALS),
		]);
	}
	for (const table of report.tables) {
		yield encode([]);
		yield encode([protectFromFormula(table.title)]);
		yield encode(table.columns.map((column) => protectFromFormula(headerOf(column, currency))));
		for (const row of table.rows) {
			yield encode(row.map((cell) => cellValue(cell, report)));
		}
	}
}

/**
 * The CSV export.
 *
 * **How to use:** `new CsvReportRenderer().render(report)`.
 * **Where to use:** register it in a report renderer registry under `csv`.
 * **Design:** Strategy; stateless.
 */
export class CsvReportRenderer implements ReportRenderer<"csv"> {
	public readonly format = "csv";

	/**
	 * The report as a streamed CSV file.
	 *
	 * **How to use:** `reply.send(renderer.render(report))`.
	 * **Where to use:** an export use case.
	 * **Design:** a `Readable` over the record generator.
	 */
	public render(report: Report): Readable {
		return Readable.from(records(report), { objectMode: false });
	}
}
