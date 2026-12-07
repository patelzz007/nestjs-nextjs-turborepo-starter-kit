// ============================================
// report-format.ts — how a report's numbers, dates and ranges read
// ============================================
// Two kinds of formatting:
// - locale-FREE (`minorToMajor`, `minorToDecimalString`, `formatTimestampUtc`): exact values a spreadsheet or a CSV
//   stores — the same bytes whatever the reader's locale;
// - locale-AWARE (`ReportFormatter`): what a person reads on a PDF page ("RM 18.50", "1,234", "7 Sep").
//
// Design: the locale is injected into `ReportFormatter` (Dependency Inversion — the kit never decides which region a
// product serves), and each formatter object memoises its `Intl` formatters (Flyweight: they are costly to build).

import { localDateInTimeZone } from "@kit/core/contracts";

import type { ReportCurrency, ReportInterval, ReportRange, ReportUnit } from "./report";

/** Base of the minor-unit exponent (10^2 sen = RM 1). */
const DECIMAL_BASE = 10;

/** Characters of `YYYY-MM-DDTHH:MM` at the start of `Date#toISOString()`. */
const ISO_MINUTE_PRECISION_LENGTH = 16;

/** Human name of each bucket width. */
export const REPORT_INTERVAL_LABELS: Readonly<Record<ReportInterval, string>> = {
	day: "Daily",
	week: "Weekly (Monday start)",
	month: "Monthly",
};

/** How a bucket start reads as a chart axis label, per bucket width ("7 Sep", "Sep 2026"). */
const BUCKET_LABEL_OPTIONS: Readonly<Record<ReportInterval, Intl.DateTimeFormatOptions>> = {
	day: { day: "numeric", month: "short" },
	week: { day: "numeric", month: "short" },
	month: { month: "short", year: "numeric" },
};

/**
 * `minor` in major units of `currency` (1850 sen → 18.5) — what a spreadsheet stores in a currency cell.
 *
 * **How to use:** `minorToMajor(cell.minor, report.currency)`.
 * **Where to use:** any numeric (not text) money output.
 * **Design:** pure function.
 */
export function minorToMajor(minor: number, currency: ReportCurrency): number {
	return minor / DECIMAL_BASE ** currency.minorUnitExponent;
}

/**
 * `minor` as a fixed-decimal string in major units (1850 → "18.50") — exact and locale-free.
 *
 * **How to use:** `minorToDecimalString(cell.minor, report.currency)`.
 * **Where to use:** text outputs a machine reads back (CSV).
 * **Design:** pure function.
 */
export function minorToDecimalString(minor: number, currency: ReportCurrency): string {
	return minorToMajor(minor, currency).toFixed(currency.minorUnitExponent);
}

/**
 * An instant as `YYYY-MM-DD HH:MM UTC` — a report's "generated at" stamp, the same in every locale.
 *
 * **How to use:** `formatTimestampUtc(report.generatedAt)`.
 * **Where to use:** report metadata lines.
 * **Design:** pure function.
 */
export function formatTimestampUtc(epochMs: number): string {
	return `${new Date(epochMs).toISOString().slice(0, ISO_MINUTE_PRECISION_LENGTH).replace("T", " ")} UTC`;
}

/**
 * "2026-09-01 to 2026-09-30 (Asia/Kuala_Lumpur)" — the last day INCLUDED (`to` is exclusive). Locale-free.
 *
 * **How to use:** `formatRange(report.range)`; for the previous range pass `{ from: previousFrom, to: previousTo, timeZone }`.
 * **Where to use:** report headers and metadata.
 * **Design:** pure function.
 */
export function formatRange(range: Pick<ReportRange, "from" | "to" | "timeZone">): string {
	return `${localDateInTimeZone(range.from, range.timeZone)} to ${localDateInTimeZone(range.to - 1, range.timeZone)} (${range.timeZone})`;
}

/**
 * Locale-aware display formatting of one region (money with its symbol, grouped counts, one-decimal percentages,
 * compact axis values, bucket labels).
 *
 * **How to use:** `const formatter = new ReportFormatter("en-MY"); formatter.money(1850, currency)` → "RM 18.50".
 * **Where to use:** renderers whose output a person reads (the PDF); build one per locale and share it.
 * **Design:** Dependency Inversion (the locale is given, never assumed) + Flyweight (`Intl` formatters built once
 * per formatter and currency). Single Responsibility: it turns numbers into text, nothing else.
 */
export class ReportFormatter {
	private readonly _locale: string;
	private readonly _count: Intl.NumberFormat;
	private readonly _percent: Intl.NumberFormat;
	private readonly _compact: Intl.NumberFormat;
	private readonly _money = new Map<string, Intl.NumberFormat>();

	/**
	 * Builds the formatters of `locale`.
	 *
	 * **How to use:** `new ReportFormatter(region.locale)`.
	 * **Where to use:** once per locale, at composition time.
	 * **Design:** constructor injection of the locale.
	 */
	public constructor(locale: string) {
		this._locale = locale;
		this._count = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 });
		this._percent = new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
		this._compact = new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: 1 });
	}

	/**
	 * `minor` as display money ("RM 18.50").
	 *
	 * **How to use:** `formatter.money(cell.minor, report.currency)`.
	 * **Where to use:** money a person reads.
	 * **Design:** memoised formatter per currency (Flyweight).
	 */
	public money(minor: number, currency: ReportCurrency): string {
		let formatter = this._money.get(currency.code);
		if (formatter === undefined) {
			formatter = new Intl.NumberFormat(this._locale, { style: "currency", currency: currency.code, currencyDisplay: "symbol" });
			this._money.set(currency.code, formatter);
		}
		return formatter.format(minorToMajor(minor, currency));
	}

	/**
	 * A count with grouping ("1,234").
	 *
	 * **How to use:** `formatter.count(cell.value)`.
	 * **Where to use:** counts a person reads.
	 * **Design:** pure over the injected locale.
	 */
	public count(value: number): string {
		return this._count.format(value);
	}

	/**
	 * A percentage with one decimal ("12.5%").
	 *
	 * **How to use:** `formatter.percent(cell.value)` (12.5 means 12.5 %).
	 * **Where to use:** percentages a person reads.
	 * **Design:** pure over the injected locale.
	 */
	public percent(value: number): string {
		return `${this._percent.format(value)}%`;
	}

	/**
	 * A chart axis value, compact ("1.2K"); money is shown in major units.
	 *
	 * **How to use:** `formatter.compact(value, chart.unit, report.currency)`.
	 * **Where to use:** chart value axes.
	 * **Design:** pure over the injected locale.
	 */
	public compact(value: number, unit: Exclude<ReportUnit, "percent">, currency: ReportCurrency): string {
		return this._compact.format(unit === "money" ? minorToMajor(value, currency) : value);
	}

	/**
	 * A value in its unit, for display.
	 *
	 * **How to use:** `formatter.unitValue(kpi.comparison.value, kpi.unit, report.currency)`.
	 * **Where to use:** KPI cards.
	 * **Design:** exhaustive switch over {@link ReportUnit} (a new unit fails to compile here).
	 */
	public unitValue(value: number, unit: ReportUnit, currency: ReportCurrency): string {
		switch (unit) {
			case "money":
				return this.money(value, currency);
			case "count":
				return this.count(value);
			case "percent":
				return this.percent(value);
		}
	}

	/**
	 * "+12.5% vs previous period", "-3 vs previous period (no base)", or "No change vs previous period".
	 *
	 * **How to use:** `formatter.change(comparison.change, comparison.changePercent, kpi.unit, report.currency)`.
	 * **Where to use:** the change line under a KPI.
	 * **Design:** pure over the injected locale.
	 */
	public change(change: number, changePercent: number | null, unit: ReportUnit, currency: ReportCurrency): string {
		if (change === 0) {
			return "No change vs previous period";
		}
		const sign = change > 0 ? "+" : "-";
		if (changePercent !== null) {
			return `${sign}${this.percent(Math.abs(changePercent))} vs previous period`;
		}
		return `${sign}${this.unitValue(Math.abs(change), unit, currency)} vs previous period (no base)`;
	}

	/**
	 * A bucket start as an axis label in `timeZone` ("7 Sep", "Sep 2026").
	 *
	 * **How to use:** `formatter.bucketLabel(point.start, range.interval, range.timeZone)`.
	 * **Where to use:** chart category axes.
	 * **Design:** pure over the injected locale.
	 */
	public bucketLabel(start: number, interval: ReportInterval, timeZone: string): string {
		return new Intl.DateTimeFormat(this._locale, { ...BUCKET_LABEL_OPTIONS[interval], timeZone }).format(start);
	}
}
