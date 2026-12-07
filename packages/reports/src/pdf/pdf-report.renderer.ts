// ============================================
// pdf-report.renderer.ts — the PDF format strategy (PDFKit, streamed)
// ============================================
// A branded header with the subject, range, time zone and interval; the KPI cards with their change vs the previous
// range; vector charts of the main series (`pdf-chart.ts`); then every table, paginated with its header row repeated
// on each new page, and a "page n of m" footer.
//
// Design: Strategy (implements `ReportRenderer`); every product choice — the fonts, the locale (through
// `ReportFormatter`) and the colours — is injected (Dependency Inversion), so the kit holds no brand. The layout lives
// in a private one-shot class (`PdfReportLayout`) that owns the cursor of one document (Single Responsibility).

import type { Readable } from "node:stream";

import { localDateInTimeZone } from "@kit/core/contracts";
import PDFDocument from "pdfkit";

import type { Report, ReportCell, ReportColumn, ReportKpi, ReportTable } from "../report";
import { formatRange, formatTimestampUtc, REPORT_INTERVAL_LABELS, type ReportFormatter } from "../report-format";
import type { ReportRenderer } from "../report-renderer";
import { forwardedStream } from "../report-stream";
import { drawChart, type ChartCanvas, type ChartStyle } from "./pdf-chart";
import { PdfText, type PdfDocument, type PdfTextBox, type PdfTextStyle } from "./pdf-text";
import type { ReportFontRegistry } from "./report-font-registry";
import type { ReportFontWeight } from "./report-fonts";

/** The colours of a PDF report. */
export interface PdfReportColors {
	/** The top band and the brand line. */
	readonly brand: string;
	readonly text: string;
	readonly muted: string;
	readonly rule: string;
	readonly headerFill: string;
	readonly zebraFill: string;
	/** A KPI that went up / down. */
	readonly positive: string;
	readonly negative: string;
	readonly axis: string;
	readonly grid: string;
	/** Series colours of a chart, in order (cycled). */
	readonly chartPalette: readonly string[];
}

/** Neutral greys with an indigo brand — spread it and override `brand` / `chartPalette` for a product's own look. */
export const DEFAULT_PDF_REPORT_COLORS: PdfReportColors = {
	brand: "#4F46E5",
	text: "#111827",
	muted: "#6B7280",
	rule: "#E5E7EB",
	headerFill: "#F3F4F6",
	zebraFill: "#FAFAFA",
	positive: "#047857",
	negative: "#B91C1C",
	axis: "#9CA3AF",
	grid: "#E5E7EB",
	chartPalette: ["#4F46E5", "#D97706", "#0D9488", "#E11D48"],
};

/** Where a PDF export gets its fonts: a fresh, validated registry per export (`ReportFontLoader` fits). */
export interface ReportFontSource {
	load(): ReportFontRegistry;
}

/** What {@link PdfReportRenderer} is built from. */
export interface PdfReportRendererOptions {
	readonly fonts: ReportFontSource;
	/** Formats money, counts, percentages and axis labels in the product's locale. */
	readonly formatter: ReportFormatter;
	readonly colors: PdfReportColors;
}

/** A4 portrait, in points. */
const PAGE_SIZE = "A4";
const PAGE_MARGIN = 48;

/** Typography (points). */
const BRAND_FONT_SIZE = 10;
const TITLE_FONT_SIZE = 20;
const SUBTITLE_FONT_SIZE = 12;
const META_FONT_SIZE = 9;
const SECTION_FONT_SIZE = 13;
const KPI_LABEL_FONT_SIZE = 8;
const KPI_VALUE_FONT_SIZE = 14;
const KPI_CHANGE_FONT_SIZE = 7;
const TABLE_FONT_SIZE = 8;
const FOOTER_FONT_SIZE = 7;

/** Layout (points). */
const KPI_COLUMNS = 4;
const KPI_CARD_HEIGHT = 56;
const KPI_GAP = 8;
const KPI_PADDING = 8;
const CHART_HEIGHT = 170;
const SECTION_GAP = 18;
const TABLE_ROW_HEIGHT = 16;
const TABLE_CELL_PADDING = 4;
const TABLE_TEXT_OFFSET = 4;
const FIXED_COLUMN_WIDTH = 72;
const NARROW_COLUMN_WIDTH = 52;
const MIN_TEXT_COLUMN_WIDTH = 90;
const FOOTER_OFFSET = 20;
const BAND_HEIGHT = 4;
/** Space after a header line (points). */
const LINE_GAP = 4;
/** Offsets of the value and the change line below the KPI label. */
const KPI_VALUE_OFFSET = 12;
const KPI_CHANGE_OFFSET = 32;

/**
 * PDFKit's document as the chart drawer's canvas. Text goes through {@link PdfText} (per-script fonts) with the
 * colour and size the chart set last.
 *
 * **Design:** Adapter (PDFKit → `ChartCanvas`).
 */
function canvasOf(doc: PdfDocument, text: PdfText, initialColor: string): ChartCanvas {
	let fillColor = initialColor;
	let fontSize = TABLE_FONT_SIZE;
	return {
		moveTo: (x, y): void => {
			doc.moveTo(x, y);
		},
		lineTo: (x, y): void => {
			doc.lineTo(x, y);
		},
		rect: (x, y, width, height): void => {
			doc.rect(x, y, width, height);
		},
		circle: (x, y, radius): void => {
			doc.circle(x, y, radius);
		},
		stroke: (): void => {
			doc.stroke();
		},
		fill: (): void => {
			doc.fill();
		},
		lineWidth: (width): void => {
			doc.lineWidth(width);
		},
		strokeColor: (color): void => {
			doc.strokeColor(color);
		},
		fillColor: (color): void => {
			fillColor = color;
			doc.fillColor(color);
		},
		fontSize: (size): void => {
			fontSize = size;
		},
		text: (value, x, y, options): void => {
			text.draw(value, x, y, { size: fontSize, weight: "regular", color: fillColor }, { width: options.width, align: options.align });
		},
	};
}

/**
 * The PDF export.
 *
 * **How to use:** `new PdfReportRenderer({ fonts: new ReportFontLoader(families), formatter: new ReportFormatter(locale), colors: DEFAULT_PDF_REPORT_COLORS }).render(report)`.
 * **Where to use:** register it in a {@link ReportRenderer} registry under `pdf`.
 * **Design:** Strategy; constructor injection of fonts, formatter and colours.
 */
export class PdfReportRenderer implements ReportRenderer<"pdf"> {
	public readonly format = "pdf";
	private readonly _options: PdfReportRendererOptions;

	/**
	 * Keeps the injected collaborators.
	 *
	 * **How to use:** see the class.
	 * **Where to use:** composition time.
	 * **Design:** constructor injection.
	 */
	public constructor(options: PdfReportRendererOptions) {
		this._options = options;
	}

	/**
	 * The report as a streamed PDF. Fonts are loaded for this export only; a missing font throws here, before any
	 * byte is streamed.
	 *
	 * **How to use:** `const body = renderer.render(report); reply.send(body)`.
	 * **Where to use:** an export use case.
	 * **Design:** Template of one export: load fonts → lay out → end the document.
	 */
	public render(report: Report): Readable {
		const fonts = this._options.fonts.load();
		const doc = new PDFDocument({
			size: PAGE_SIZE,
			margin: PAGE_MARGIN,
			bufferPages: true,
			info: {
				Title: `${report.title} — ${report.subjectName}`,
				Author: report.brand,
				Subject: formatRange(report.range),
				CreationDate: new Date(report.generatedAt),
			},
		});
		const output = forwardedStream(doc);
		new PdfReportLayout(doc, new PdfText(doc, fonts), report, this._options).draw();
		doc.end();
		return output;
	}
}

/** One cell of a PDF table row. */
interface PdfCell {
	readonly text: string;
	readonly align: "left" | "right";
}

/**
 * Lays one report out on one document, top to bottom.
 *
 * **Design:** a one-shot layout object owning the vertical cursor (Single Responsibility: placement only; text
 * drawing is {@link PdfText}'s, number formatting the injected formatter's).
 */
class PdfReportLayout {
	private readonly _doc: PdfDocument;
	private readonly _text: PdfText;
	private readonly _report: Report;
	private readonly _formatter: ReportFormatter;
	private readonly _colors: PdfReportColors;
	/** Top of the next thing drawn on the current page. */
	private _y = PAGE_MARGIN;

	/**
	 * Binds the layout to one document and one report.
	 *
	 * **Design:** constructor injection.
	 */
	public constructor(doc: PdfDocument, text: PdfText, report: Report, options: PdfReportRendererOptions) {
		this._doc = doc;
		this._text = text;
		this._report = report;
		this._formatter = options.formatter;
		this._colors = options.colors;
	}

	/**
	 * Header, KPIs, charts, tables, then the footers.
	 *
	 * **Design:** Template Method of the page order.
	 */
	public draw(): void {
		this.drawHeader();
		this.drawKpis();
		for (const chart of this._report.charts) {
			this.ensureSpace(CHART_HEIGHT + SECTION_GAP);
			drawChart(
				canvasOf(this._doc, this._text, this._colors.text),
				{ x: PAGE_MARGIN, y: this._y, width: this.contentWidth(), height: CHART_HEIGHT },
				chart,
				this.chartStyle(chart.unit),
			);
			this._y += CHART_HEIGHT + SECTION_GAP;
		}
		for (const table of this._report.tables) {
			this.drawTable(table);
		}
		this.drawFooters();
	}

	/**
	 * Page width inside the margins.
	 *
	 * **Design:** query.
	 */
	private contentWidth(): number {
		return this._doc.page.width - 2 * PAGE_MARGIN;
	}

	/**
	 * The lowest y content may reach.
	 *
	 * **Design:** query.
	 */
	private bottom(): number {
		return this._doc.page.height - PAGE_MARGIN;
	}

	/**
	 * Starts a new page unless `height` points still fit.
	 *
	 * **Design:** pagination guard.
	 */
	private ensureSpace(height: number): void {
		if (this._y + height > this.bottom()) {
			this.newPage();
		}
	}

	/**
	 * A new page with the cursor at its top margin.
	 *
	 * **Design:** pagination command.
	 */
	private newPage(): void {
		this._doc.addPage();
		this._y = PAGE_MARGIN;
	}

	/**
	 * One full-width line (cut with "…" if too long), then the cursor moves below it.
	 *
	 * **Design:** drawing helper.
	 */
	private line(value: string, style: PdfTextStyle): void {
		this._text.draw(value, PAGE_MARGIN, this._y, style, { width: this.contentWidth(), align: "left" });
		this._y += this._text.lineHeight(style.size) + LINE_GAP;
	}

	/**
	 * The brand band, title, subject and the range / interval / currency / generated-at lines.
	 *
	 * **Design:** drawing helper.
	 */
	private drawHeader(): void {
		const report = this._report;
		const colors = this._colors;
		this._doc.rect(0, 0, this._doc.page.width, BAND_HEIGHT).fillColor(colors.brand).fill();
		this.line(report.brand.toUpperCase(), { size: BRAND_FONT_SIZE, weight: "bold", color: colors.brand });
		this.line(report.title, { size: TITLE_FONT_SIZE, weight: "bold", color: colors.text });
		this.line(report.subjectName, { size: SUBTITLE_FONT_SIZE, weight: "regular", color: colors.text });
		const meta: PdfTextStyle = { size: META_FONT_SIZE, weight: "regular", color: colors.muted };
		this.line(`Range: ${formatRange(report.range)}`, meta);
		const previous = formatRange({ from: report.range.previousFrom, to: report.range.previousTo, timeZone: report.range.timeZone });
		this.line(`Interval: ${REPORT_INTERVAL_LABELS[report.range.interval]} · Currency: ${report.currency.code} · Compared with ${previous}`, meta);
		this.line(`Generated ${formatTimestampUtc(report.generatedAt)}`, meta);
		this._y += SECTION_GAP / 2;
	}

	/**
	 * The KPI cards, {@link KPI_COLUMNS} per row.
	 *
	 * **Design:** drawing helper.
	 */
	private drawKpis(): void {
		const cardWidth = (this.contentWidth() - (KPI_COLUMNS - 1) * KPI_GAP) / KPI_COLUMNS;
		const top = this._y;
		this._report.kpis.forEach((kpi, index) => {
			const column = index % KPI_COLUMNS;
			const row = Math.floor(index / KPI_COLUMNS);
			this.drawKpiCard(kpi, PAGE_MARGIN + column * (cardWidth + KPI_GAP), top + row * (KPI_CARD_HEIGHT + KPI_GAP), cardWidth);
		});
		this._y = top + Math.ceil(this._report.kpis.length / KPI_COLUMNS) * (KPI_CARD_HEIGHT + KPI_GAP) + SECTION_GAP;
	}

	/**
	 * One KPI card: label, value, and its change coloured by direction.
	 *
	 * **Design:** drawing helper.
	 */
	private drawKpiCard(kpi: ReportKpi, x: number, y: number, width: number): void {
		const { comparison } = kpi;
		const { currency } = this._report;
		const colors = this._colors;
		const box: PdfTextBox = { width: width - 2 * KPI_PADDING, align: "left" };
		this._doc.rect(x, y, width, KPI_CARD_HEIGHT).lineWidth(1).strokeColor(colors.rule).stroke();
		this._text.draw(kpi.label, x + KPI_PADDING, y + KPI_PADDING, { size: KPI_LABEL_FONT_SIZE, weight: "regular", color: colors.muted }, box);
		this._text.draw(
			this._formatter.unitValue(comparison.value, kpi.unit, currency),
			x + KPI_PADDING,
			y + KPI_PADDING + KPI_VALUE_OFFSET,
			{ size: KPI_VALUE_FONT_SIZE, weight: "bold", color: colors.text },
			box,
		);
		const changeColor = comparison.change > 0 ? colors.positive : comparison.change < 0 ? colors.negative : colors.muted;
		this._text.draw(
			this._formatter.change(comparison.change, comparison.changePercent, kpi.unit, currency),
			x + KPI_PADDING,
			y + KPI_PADDING + KPI_CHANGE_OFFSET,
			{ size: KPI_CHANGE_FONT_SIZE, weight: "regular", color: changeColor },
			box,
		);
	}

	/**
	 * How a chart of `unit` reads: compact values, bucket labels in the report's zone, the palette.
	 *
	 * **Design:** builds the chart's Strategy object from the injected formatter and colours.
	 */
	private chartStyle(unit: "money" | "count"): ChartStyle {
		const { currency, range } = this._report;
		const colors = this._colors;
		return {
			formatValue: (value: number): string => this._formatter.compact(value, unit, currency),
			labelOf: (start: number): string => this._formatter.bucketLabel(start, range.interval, range.timeZone),
			palette: colors.chartPalette,
			axisColor: colors.axis,
			gridColor: colors.grid,
			textColor: colors.muted,
		};
	}

	/**
	 * Column widths: numbers / dates get a fixed width; text columns share the rest, in proportion to their widest
	 * measured content (min {@link MIN_TEXT_COLUMN_WIDTH}).
	 *
	 * **Design:** pure layout computation over measured text.
	 */
	private columnWidths(table: ReportTable): number[] {
		const { columns } = table;
		// A number / date column is at least as wide as its (bold) header, so the header is never cut.
		const fixedWidthOf = (column: ReportColumn): number =>
			Math.max(
				column.kind === "boolean" ? NARROW_COLUMN_WIDTH : FIXED_COLUMN_WIDTH,
				this._text.width(this.headerLabel(column), TABLE_FONT_SIZE, "bold") + 2 * TABLE_CELL_PADDING,
			);
		const available = this.contentWidth();
		const textIndexes = columns.flatMap((column, index) => (column.kind === "text" ? [index] : []));
		if (textIndexes.length === 0) {
			return columns.map(() => available / columns.length);
		}
		const fixedTotal = columns.filter((column) => column.kind !== "text").reduce((total, column) => total + fixedWidthOf(column), 0);
		const textSpace = Math.max(MIN_TEXT_COLUMN_WIDTH * textIndexes.length, available - fixedTotal);
		// Each text column's widest content (at least the minimum); a number / date column keeps its fixed width.
		const widestOf = (index: number): number =>
			Math.max(
				MIN_TEXT_COLUMN_WIDTH,
				...table.rows.map((row) => {
					const cell = row[index];
					return cell?.kind === "text" ? this._text.width(cell.value, TABLE_FONT_SIZE, "regular") + 2 * TABLE_CELL_PADDING : 0;
				}),
			);
		const sized = columns.map((column, index) => ({ isText: column.kind === "text", width: column.kind === "text" ? widestOf(index) : fixedWidthOf(column) }));
		const totalWidest = sized.filter((column) => column.isText).reduce((total, column) => total + column.width, 0);
		return sized.map((column) => (column.isText ? (textSpace * column.width) / totalWidest : column.width));
	}

	/**
	 * A titled table, continued under a repeated header on each new page.
	 *
	 * **Design:** drawing helper with pagination.
	 */
	private drawTable(table: ReportTable): void {
		const widths = this.columnWidths(table);
		const title: PdfTextStyle = { size: SECTION_FONT_SIZE, weight: "bold", color: this._colors.text };
		this.ensureSpace(this._text.lineHeight(SECTION_FONT_SIZE) + 2 * TABLE_ROW_HEIGHT);
		this.line(table.title, title);
		this.drawTableHeader(table.columns, widths);
		if (table.rows.length === 0) {
			this.drawRow([{ text: "No data in this range", align: "left" }], [this.contentWidth()], false, "regular");
		}
		table.rows.forEach((row, rowIndex) => {
			if (this._y + TABLE_ROW_HEIGHT > this.bottom()) {
				this.newPage();
				this.line(`${table.title} (continued)`, title);
				this.drawTableHeader(table.columns, widths);
			}
			this.drawRow(
				row.map((cell) => this.cellText(cell)),
				widths,
				rowIndex % 2 === 1,
				"regular",
			);
		});
		this._y += SECTION_GAP;
	}

	/**
	 * A column header naming the currency of a money column.
	 *
	 * **Design:** query.
	 */
	private headerLabel(column: ReportColumn): string {
		return column.kind === "money" ? `${column.header} (${this._report.currency.code})` : column.header;
	}

	/**
	 * The shaded header row (text left, numbers right).
	 *
	 * **Design:** drawing helper.
	 */
	private drawTableHeader(columns: readonly ReportColumn[], widths: readonly number[]): void {
		this._doc.rect(PAGE_MARGIN, this._y, this.contentWidth(), TABLE_ROW_HEIGHT).fillColor(this._colors.headerFill).fill();
		this.drawRow(
			columns.map((column) => ({ text: this.headerLabel(column), align: column.kind === "text" ? "left" : "right" })),
			widths,
			false,
			"bold",
		);
	}

	/**
	 * One row of cells, optionally zebra-shaded.
	 *
	 * **Design:** drawing helper.
	 */
	private drawRow(cells: readonly PdfCell[], widths: readonly number[], isShaded: boolean, weight: ReportFontWeight): void {
		if (isShaded) {
			this._doc.rect(PAGE_MARGIN, this._y, this.contentWidth(), TABLE_ROW_HEIGHT).fillColor(this._colors.zebraFill).fill();
		}
		let x = PAGE_MARGIN;
		cells.forEach((cell, index) => {
			const width = widths[index] ?? 0;
			this._text.draw(
				cell.text,
				x + TABLE_CELL_PADDING,
				this._y + TABLE_TEXT_OFFSET,
				{ size: TABLE_FONT_SIZE, weight, color: this._colors.text },
				{ width: width - 2 * TABLE_CELL_PADDING, align: cell.align },
			);
			x += width;
		});
		this._y += TABLE_ROW_HEIGHT;
	}

	/**
	 * How one cell reads and aligns.
	 *
	 * **Design:** exhaustive switch over the cell kinds (a new kind fails to compile here).
	 */
	private cellText(cell: ReportCell): PdfCell {
		const { currency, range } = this._report;
		switch (cell.kind) {
			case "text":
				return { text: cell.value, align: "left" };
			case "count":
				return { text: this._formatter.count(cell.value), align: "right" };
			case "money":
				return { text: this._formatter.money(cell.minor, currency), align: "right" };
			case "percent":
				return { text: this._formatter.percent(cell.value), align: "right" };
			case "date":
				return { text: localDateInTimeZone(cell.epochMs, range.timeZone), align: "right" };
			case "boolean":
				return { text: cell.value ? "Yes" : "No", align: "right" };
		}
	}

	/**
	 * "Brand · Subject · Page n of m" on every page (pages are buffered until the end so `m` is known).
	 *
	 * **Design:** a final pass over the buffered pages.
	 */
	private drawFooters(): void {
		const pages = this._doc.bufferedPageRange();
		for (let index = pages.start; index < pages.start + pages.count; index += 1) {
			this._doc.switchToPage(index);
			// Writing below the bottom margin would otherwise make PDFKit start a new page.
			this._doc.page.margins.bottom = 0;
			this._text.draw(
				`${this._report.brand} · ${this._report.subjectName} · Page ${String(index - pages.start + 1)} of ${String(pages.count)}`,
				PAGE_MARGIN,
				this._doc.page.height - PAGE_MARGIN + FOOTER_OFFSET,
				{ size: FOOTER_FONT_SIZE, weight: "regular", color: this._colors.muted },
				{ width: this.contentWidth(), align: "center" },
			);
		}
	}
}
