// ============================================
// report-renderers.ts — this product's export formats, composed from @kit/reports
// ============================================
// The kit owns the renderers; this file decides which formats exist (the shared `AnalyticsExportFormatSchema`), which
// fonts the PDF draws with (`REPORT_FONT_FAMILIES`), which locale numbers read in (the platform display region) and
// the PDF colours.
//
// Design: Composition Root of the reporting context's export formats (Dependency Inversion: the exporter depends on
// `ReportRendererPort`; only this file names concrete renderers). Fonts load per export (ADR 059): the API boots
// without parsing them, and nothing parsed is kept between exports.

import { DEFAULT_PDF_REPORT_COLORS, PdfReportRenderer, ReportFontLoader, type ReportFontSource } from "@kit/reports/pdf";
import { CsvReportRenderer, ReportFormatter, ReportRendererRegistry } from "@kit/reports";
import { XlsxReportRenderer } from "@kit/reports/xlsx";
import type { FactoryProvider } from "@nestjs/common";
import { AnalyticsExportFormatSchema, PLATFORM_DISPLAY_REGION } from "@workspace/shared";

import type { ReportRendererPort } from "../../application/ports/report-renderer.port";
import { REPORT_RENDERERS } from "../../application/ports/reporting.tokens";
import { REPORT_FONT_FAMILIES } from "./fonts/noto-report-fonts";

/**
 * The CSV, XLSX and PDF renderers of every export format, checked once when built.
 *
 * **How to use:** `createReportRenderers(new ReportFontLoader(REPORT_FONT_FAMILIES)).rendererFor("pdf")`; tests pass a
 * loader that reuses one parsed registry.
 * **Where to use:** the `REPORT_RENDERERS` provider (and renderer tests).
 * **Design:** Factory over the kit's Strategy registry; the font source is injected.
 */
export function createReportRenderers(fonts: ReportFontSource): ReportRendererPort {
	return new ReportRendererRegistry({
		formats: AnalyticsExportFormatSchema.options,
		renderers: {
			csv: new CsvReportRenderer(),
			xlsx: new XlsxReportRenderer(),
			pdf: new PdfReportRenderer({ fonts, formatter: new ReportFormatter(PLATFORM_DISPLAY_REGION.locale), colors: DEFAULT_PDF_REPORT_COLORS }),
		},
	});
}

/**
 * The production renderers: the PDF draws with the bundled Noto families (loaded on each PDF export, not here).
 *
 * **How to use:** the `REPORT_RENDERERS_PROVIDER` factory.
 * **Where to use:** composition only.
 * **Design:** Factory method binding the product's font table.
 */
export function createDefaultReportRenderers(): ReportRendererPort {
	return createReportRenderers(new ReportFontLoader(REPORT_FONT_FAMILIES));
}

/** Nest provider of the export renderers. */
export const REPORT_RENDERERS_PROVIDER: FactoryProvider<ReportRendererPort> = { provide: REPORT_RENDERERS, useFactory: createDefaultReportRenderers };
