// The PDF renderer, its vector chart drawer, mixed-script text and the font registry (needs `pdfkit` and `fontkit`).
export {
	CHART_MAX_X_LABELS,
	CHART_VALUE_TICKS,
	drawChart,
	labelledIndices,
	niceAxis,
	type ChartArea,
	type ChartCanvas,
	type ChartStyle,
	type ChartTextOptions,
	type NiceAxis,
} from "./pdf-chart";
export { DEFAULT_PDF_REPORT_COLORS, PdfReportRenderer, type PdfReportColors, type PdfReportRendererOptions, type ReportFontSource } from "./pdf-report.renderer";
export { PdfText, type PdfDocument, type PdfTextBox, type PdfTextStyle } from "./pdf-text";
export { ReportFontInvalidError, ReportFontLoader, ReportFontMissingError, ReportFontRegistry, reportFontName, type LoadedReportFontFace } from "./report-font-registry";
export {
	codePointOf,
	FALLBACK_FONT_KEY,
	familyForCodePoint,
	REPORT_FONT_WEIGHTS,
	segmentByScript,
	type CodePointRange,
	type ReportFontFamily,
	type ReportFontFile,
	type ReportFontWeight,
	type ScriptRun,
} from "./report-fonts";
