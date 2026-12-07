// ============================================
// report.ts — the ONE report model every export format renders
// ============================================
// A product builds a `Report` once (from the same numbers its screens show), then hands it to a format strategy
// (`ReportRenderer`: CSV, XLSX, PDF). A renderer only lays this model out — it never queries a database and never
// recomputes a number — so every format agrees with every other and with the screen the person was looking at.
//
// Design: a plain, immutable data model (Value Objects). Cells are a discriminated union, so a new cell kind fails to
// compile in every renderer until each one handles it (Open/Closed, checked by the compiler).

import { z } from "zod";

/**
 * One table cell, typed by what it holds so every format can render it natively (a spreadsheet number, a currency,
 * a date …).
 */
export type ReportCell =
	| { readonly kind: "text"; readonly value: string }
	| { readonly kind: "count"; readonly value: number }
	/** Integer minor units of the report's currency. */
	| { readonly kind: "money"; readonly minor: number }
	/** A percentage: 12.5 = 12.5 %. */
	| { readonly kind: "percent"; readonly value: number }
	/** An instant shown as its calendar date in the report's time zone (a bucket start). */
	| { readonly kind: "date"; readonly epochMs: number }
	| { readonly kind: "boolean"; readonly value: boolean };

/** The kind of a {@link ReportCell}. */
export type ReportCellKind = ReportCell["kind"];

/** A column: its header and the kind of every cell in it. */
export interface ReportColumn {
	readonly header: string;
	readonly kind: ReportCellKind;
}

/** One section of the report (a series or a breakdown), rendered as a table / sheet. */
export interface ReportTable {
	/** Stable machine key (`series`, `stores`, …) — {@link reportRowCounts} counts rows per key. */
	readonly key: string;
	readonly title: string;
	readonly columns: readonly ReportColumn[];
	readonly rows: readonly (readonly ReportCell[])[];
}

/** What a KPI's numbers are: money (minor units), a count, or a percentage. */
export type ReportUnit = "money" | "count" | "percent";

/** A number compared with the same number over the previous range of equal length. */
export interface ReportComparison {
	readonly value: number;
	readonly previous: number;
	/** `value - previous`. */
	readonly change: number;
	/** The change as a percentage of `previous`; `null` when there is no previous base (previous = 0). */
	readonly changePercent: number | null;
}

/** One headline number, compared with the previous range. */
export interface ReportKpi {
	readonly label: string;
	readonly unit: ReportUnit;
	readonly comparison: ReportComparison;
}

/** One line / bar series of a chart: a value per bucket start. */
export interface ReportChartSeries {
	readonly label: string;
	readonly points: readonly { readonly start: number; readonly value: number }[];
}

/** A chart of the report's main series (drawn as vector graphics in the PDF). */
export interface ReportChart {
	readonly title: string;
	readonly kind: "bar" | "line";
	/** Unit of every series in the chart (one value axis). */
	readonly unit: Exclude<ReportUnit, "percent">;
	readonly series: readonly ReportChartSeries[];
}

/** How wide one bucket of the report's series is — the kit's own schema (a kit never imports a product's), so a product can validate a requested interval with it. */
export const ReportIntervalSchema = z.enum(["day", "week", "month"]);

/** How wide one bucket of the report's series is. */
export type ReportInterval = z.output<typeof ReportIntervalSchema>;

/** The range a report covers (`to` exclusive) and the previous range of equal length it is compared with. */
export interface ReportRange {
	readonly from: number;
	readonly to: number;
	/** IANA zone every date of the report is shown in. */
	readonly timeZone: string;
	readonly interval: ReportInterval;
	readonly previousFrom: number;
	readonly previousTo: number;
}

/** The currency every money cell is in: its ISO 4217 code and how many decimal places its minor unit has (MYR: 2). */
export interface ReportCurrency {
	readonly code: string;
	readonly minorUnitExponent: number;
}

/** The whole report. */
export interface Report {
	/** Product name shown on the report. */
	readonly brand: string;
	readonly title: string;
	/** Whose report, as a person reads it ("Brew & Bean", "All merchants"). */
	readonly subjectName: string;
	/** Whose report, as a file name reads it (a slug). */
	readonly subjectKey: string;
	readonly generatedAt: number;
	readonly range: ReportRange;
	readonly currency: ReportCurrency;
	readonly kpis: readonly ReportKpi[];
	readonly charts: readonly ReportChart[];
	readonly tables: readonly ReportTable[];
}

/**
 * Rows per table key — what an export's audit row records.
 *
 * **How to use:** `audit.record({ rowCounts: reportRowCounts(report) })`.
 * **Where to use:** wherever an export is logged or audited.
 * **Design:** pure function over the model (Single Responsibility: counting only).
 */
export function reportRowCounts(report: Report): Record<string, number> {
	return Object.fromEntries(report.tables.map((table) => [table.key, table.rows.length]));
}
