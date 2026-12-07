# `@kit/reports`

One report model, rendered as CSV, XLSX or PDF and streamed. A product builds a `Report` once — headline numbers compared with the previous range, charts of its series, tables of typed cells — from the same numbers its screens show, and hands it to a format renderer. A renderer only lays the model out; it never queries a database or recomputes a number, so every format agrees with every other. The CSV is RFC 4180 with a UTF-8 BOM and neutralises spreadsheet formulas in text cells; the XLSX has typed cells (money, counts, percentages, real dates) and frozen header rows; the PDF has a branded header, KPI cards, vector bar and line charts, paginated tables with repeated headers, a "page n of m" footer, and draws mixed-script text (Latin, Tamil, Devanagari, Han …) with one font family per script. Which formats a product offers, its locale, its colours and its fonts stay in the product.

| | |
|---|---|
| **Runtime** | Node |
| **Licence** | MIT. `"private": true` until the first publish (decision P4) |
| **Forbidden consumers** | Browser and mobile bundles (listed in `SERVER_ONLY_KIT_PACKAGES`) |

## Public exports

| Entry | What it gives | Needs |
|---|---|---|
| `@kit/reports` | The model (`Report`, `ReportCell`, `ReportTable`, `ReportKpi`, `ReportChart`, `ReportRange`, `ReportCurrency`, …), `reportRowCounts`, `ReportFormatter` (locale-injected) and the locale-free formatters, the `ReportRenderer` port, `ReportRendererRegistry`, `CsvReportRenderer` and its RFC 4180 / formula-injection helpers, the stream adapters | `@kit/core`, `zod` |
| `@kit/reports/xlsx` | `XlsxReportRenderer` and its number formats | `write-excel-file` |
| `@kit/reports/pdf` | `PdfReportRenderer`, `DEFAULT_PDF_REPORT_COLORS`, the chart drawer (`drawChart`, `niceAxis`), `PdfText`, the font model (`ReportFontFamily`, `segmentByScript`) and `ReportFontRegistry` / `ReportFontLoader` | `pdfkit`, `fontkit` |
| `@kit/reports/testing` | `readAll`, `pdfTextRuns` (a PDF's text, decoded through its ToUnicode maps), `xlsxParts` — for tests only | `fflate` |

## Binding it

```ts
const renderers = new ReportRendererRegistry({
	formats: ExportFormatSchema.options, // "csv" | "xlsx" | "pdf"
	renderers: {
		csv: new CsvReportRenderer(),
		xlsx: new XlsxReportRenderer(),
		pdf: new PdfReportRenderer({
			fonts: new ReportFontLoader(MY_FONT_FAMILIES), // a fresh validated registry per export
			formatter: new ReportFormatter("en-MY"),
			colors: { ...DEFAULT_PDF_REPORT_COLORS, brand: "#0F766E" },
		}),
	},
});
reply.send(renderers.rendererFor(format).render(report)); // a Readable
```

A font family lists its Unicode ranges, a regular and a bold font file (`new URL("…", import.meta.url)`, so a bundler emits them), its licence and a sample text it must draw. One family must use the key `FALLBACK_FONT_KEY` (`"latin"`): it draws every letter outside the other families' ranges. A missing or wrong file fails that export with `ReportFontMissingError` / `ReportFontInvalidError`, never a broken PDF.

## Options

All passed in by the caller: the formats, the locale, the colours, the font families. The package never reads `process.env` and ships no fonts.

## Required models

None.

## Tests

Unit tests in `__tests__/`, 100% on all four coverage metrics (R11). The PDF tests draw with Geist (from the dev-only `@expo-google-fonts/geist`); the font registry's failure cases break copies of it in a temporary directory. Shaping of complex scripts with a product's real fonts, and the export routes end to end, stay in the product's suites.
