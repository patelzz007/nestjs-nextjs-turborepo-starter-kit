---
"@kit/reports": minor
---

Introduce `@kit/reports`: one report model rendered as CSV, XLSX or PDF, streamed.

- `Report` / `ReportCell` / `ReportTable` / `ReportKpi` / `ReportChart`: the immutable model every format renders; `reportRowCounts` for audit rows.
- `ReportFormatter`: locale-injected money, counts, percentages, compact axis values and bucket labels; `minorToMajor`, `minorToDecimalString`, `formatRange`, `formatTimestampUtc` locale-free.
- `ReportRenderer` port and `ReportRendererRegistry` (checked at composition time); `CsvReportRenderer` (RFC 4180, UTF-8 BOM, formula-injection protection).
- `./xlsx`: `XlsxReportRenderer` (typed cells, frozen headers). `./pdf`: `PdfReportRenderer` (injected fonts, formatter and colours; vector charts; mixed-script text through `PdfText`), `ReportFontRegistry` / `ReportFontLoader`, `segmentByScript`.
- `./testing`: `readAll`, `pdfTextRuns`, `xlsxParts`.
