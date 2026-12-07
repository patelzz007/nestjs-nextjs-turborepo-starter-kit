import { ReportFontLoader, ReportFontRegistry } from "@kit/reports/pdf";

import { REPORT_FONT_FAMILIES } from "../../src/contexts/reporting/infrastructure/report/fonts/noto-report-fonts";

let registry: ReportFontRegistry | undefined;

/** The real report font registry (bundled Noto fonts), loaded once per test file. */
export function testReportFontRegistry(): ReportFontRegistry {
	registry ??= new ReportFontRegistry(REPORT_FONT_FAMILIES);
	return registry;
}

/** A loader over the real fonts that hands every render the same registry, so a test file parses them once. */
class SharedRegistryLoader extends ReportFontLoader {
	public constructor() {
		super(REPORT_FONT_FAMILIES);
	}

	public override load(): ReportFontRegistry {
		return testReportFontRegistry();
	}
}

export function testReportFontLoader(): ReportFontLoader {
	return new SharedRegistryLoader();
}
