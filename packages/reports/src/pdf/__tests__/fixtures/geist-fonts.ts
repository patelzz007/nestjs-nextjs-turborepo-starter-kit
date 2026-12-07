import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

import { ReportFormatter } from "../../../report-format";
import { DEFAULT_PDF_REPORT_COLORS, PdfReportRenderer, type PdfReportRendererOptions } from "../../pdf-report.renderer";
import { ReportFontLoader, ReportFontRegistry } from "../../report-font-registry";
import { FALLBACK_FONT_KEY, type ReportFontFamily } from "../../report-fonts";

const resolveFromHere = createRequire(import.meta.url);

/** `file:` URL of a file inside an installed package. */
function packageFile(specifier: string): URL {
	return pathToFileURL(resolveFromHere.resolve(specifier));
}

/** Geist (OFL, from the dev-only `@expo-google-fonts/geist` package) as the Latin fallback family of the kit's tests. */
export const GEIST_FAMILY: ReportFontFamily = {
	key: FALLBACK_FONT_KEY,
	familyName: "Geist",
	ranges: [],
	files: {
		regular: { url: packageFile("@expo-google-fonts/geist/400Regular/Geist_400Regular.ttf"), sha256: "" },
		bold: { url: packageFile("@expo-google-fonts/geist/700Bold/Geist_700Bold.ttf"), sha256: "" },
	},
	licenceUrl: packageFile("@expo-google-fonts/geist/LICENSE_FONT"),
	source: "@expo-google-fonts/geist@0.4.2",
	sampleText: "Sales RM 1,234.50",
};

let registry: ReportFontRegistry | undefined;

/** The Geist registry, parsed once per test file. */
export function geistRegistry(): ReportFontRegistry {
	registry ??= new ReportFontRegistry([GEIST_FAMILY]);
	return registry;
}

/** A loader handing every render the same Geist registry. */
class SharedGeistLoader extends ReportFontLoader {
	public constructor() {
		super([GEIST_FAMILY]);
	}

	public override load(): ReportFontRegistry {
		return geistRegistry();
	}
}

/** Renderer options over Geist, an `en-MY` formatter and the default colours. */
export function geistRendererOptions(): PdfReportRendererOptions {
	return { fonts: new SharedGeistLoader(), formatter: new ReportFormatter("en-MY"), colors: DEFAULT_PDF_REPORT_COLORS };
}

/** A PDF renderer over Geist. */
export function geistPdfRenderer(): PdfReportRenderer {
	return new PdfReportRenderer(geistRendererOptions());
}
