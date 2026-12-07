import type { ReportRenderer } from "@kit/reports";
import type { AnalyticsExportFormat } from "@workspace/shared";

/**
 * The export format → renderer lookup the exporter depends on (Dependency Inversion). Each renderer is a
 * `@kit/reports` Strategy that lays one report out as a streamed file; its `Content-Type` and file extension are the
 * shared `ANALYTICS_EXPORT_CONTENT_TYPES` / `ANALYTICS_EXPORT_FILE_EXTENSIONS` of its format. Bound in
 * `infrastructure/report/report-renderers.ts`.
 */
export interface ReportRendererPort {
	rendererFor(format: AnalyticsExportFormat): ReportRenderer<AnalyticsExportFormat>;
}
