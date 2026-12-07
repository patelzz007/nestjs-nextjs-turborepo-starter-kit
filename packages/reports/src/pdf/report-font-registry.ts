// ============================================
// report-font-registry.ts — a product's report fonts, loaded and validated, ready to draw with
// ============================================
// Design: the registry is built from data (`ReportFontFamily[]`) and fails loudly on a bad file (fail fast: a broken
// font is a clear error, never a broken PDF). `ReportFontLoader` is a Factory that builds one registry per export, so
// nothing parsed is kept between exports (memory stays flat; the export rate limit bounds the parse cost).

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { caughtValueMessage, CaughtValueSchema, type CaughtValue } from "@kit/core/contracts";
import { create, type Font } from "fontkit";

import {
	codePointOf,
	FALLBACK_FONT_KEY,
	familyForCodePoint,
	REPORT_FONT_WEIGHTS,
	segmentByScript,
	type ReportFontFamily,
	type ReportFontWeight,
	type ScriptRun,
} from "./report-fonts";

/** Any white-space character: never needs a glyph check. */
const WHITE_SPACE = /\s/u;

/**
 * A font file (or its licence) is missing or unreadable — the export (and a boot-time check) fails with this.
 *
 * **How to use:** catch it (or let it fail the export) to report a deployment missing its fonts.
 * **Where to use:** thrown only by {@link ReportFontRegistry}.
 * **Design:** a typed error with a cause chain (Liskov: an `Error` callers can narrow with `instanceof`).
 */
export class ReportFontMissingError extends Error {
	/**
	 * Names the missing file and keeps the I/O error as `cause`.
	 *
	 * **How to use:** thrown by {@link ReportFontRegistry}; catch it to report a deployment missing its fonts.
	 * **Where to use:** font loading only.
	 * **Design:** a typed error with a cause chain.
	 */
	public constructor(path: string, cause: CaughtValue) {
		super(`Report font file missing or unreadable: ${path} (PDF exports need every font file and licence of the configured families)`, { cause });
		this.name = "ReportFontMissingError";
	}
}

/**
 * A font file is not the font the registry expects (wrong family, a collection, or missing glyphs).
 *
 * **How to use:** catch it (or let it fail the export) to report a wrong font file.
 * **Where to use:** thrown only by {@link ReportFontRegistry}.
 * **Design:** a typed error (Liskov: an `Error` callers can narrow with `instanceof`).
 */
export class ReportFontInvalidError extends Error {
	/**
	 * Names the file and what is wrong with it.
	 *
	 * **How to use:** thrown by {@link ReportFontRegistry}.
	 * **Where to use:** font loading only.
	 * **Design:** a typed error.
	 */
	public constructor(path: string, reason: string) {
		super(`Report font file ${path} is invalid: ${reason}`);
		this.name = "ReportFontInvalidError";
	}
}

/** One loaded font face: its PDFKit name and bytes. */
export interface LoadedReportFontFace {
	readonly name: string;
	readonly fontKey: string;
	readonly weight: ReportFontWeight;
	readonly bytes: Buffer;
}

/**
 * The bytes at `path`, or a {@link ReportFontMissingError}.
 *
 * **Design:** translates the I/O error into the domain error (Adapter at the file-system boundary).
 */
function readOrFail(path: string): Buffer {
	try {
		return readFileSync(path);
	} catch (error) {
		throw new ReportFontMissingError(path, CaughtValueSchema.safeParse(error).data);
	}
}

/**
 * The PDFKit font name of a family's weight (`tamil-bold`).
 *
 * **How to use:** `doc.font(reportFontName(run.fontKey, "bold"))`.
 * **Where to use:** registering and selecting faces on a PDF document.
 * **Design:** pure function (one naming rule for registration and use).
 */
export function reportFontName(fontKey: string, weight: ReportFontWeight): string {
	return `${fontKey}-${weight}`;
}

/**
 * The report fonts of one export, loaded and validated when built: each file exists, parses as a single font of the
 * expected family and can draw its sample text; each licence is present. Provides the per-script segmentation every
 * PDF string is drawn with.
 *
 * **How to use:** `new ReportFontRegistry(families)` — or let a {@link ReportFontLoader} build one per export.
 * **Where to use:** inside a PDF renderer; tests build one directly.
 * **Design:** Single Responsibility (load + validate + segment); fail-fast constructor; the families are data
 * (Open/Closed: a new script is a new entry, not new code).
 */
export class ReportFontRegistry {
	private readonly _families: readonly ReportFontFamily[];
	private readonly _faces: readonly LoadedReportFontFace[];
	/** Parsed regular faces, for glyph coverage of neutral characters. */
	private readonly _coverage: ReadonlyMap<string, Font>;

	/**
	 * Loads and validates every file of `families`.
	 *
	 * **How to use:** see the class.
	 * **Where to use:** once per export (fonts are not cached between exports).
	 * **Design:** fail-fast validation; a family keyed {@link FALLBACK_FONT_KEY} is required.
	 */
	public constructor(families: readonly ReportFontFamily[]) {
		if (!families.some((family) => family.key === FALLBACK_FONT_KEY)) {
			throw new ReportFontInvalidError("report font families", `no "${FALLBACK_FONT_KEY}" fallback family is registered`);
		}
		const faces: LoadedReportFontFace[] = [];
		const coverage = new Map<string, Font>();
		for (const family of families) {
			readOrFail(fileURLToPath(family.licenceUrl));
			for (const weight of REPORT_FONT_WEIGHTS) {
				const path = fileURLToPath(family.files[weight].url);
				const bytes = readOrFail(path);
				const font = this.parse(path, bytes, family);
				faces.push({ name: reportFontName(family.key, weight), fontKey: family.key, weight, bytes });
				if (weight === "regular") {
					coverage.set(family.key, font);
				}
			}
		}
		this._families = families;
		this._faces = faces;
		this._coverage = coverage;
	}

	/**
	 * Every face to register with a PDF document.
	 *
	 * **How to use:** `for (const face of registry.allFaces()) doc.registerFont(face.name, face.bytes)`.
	 * **Where to use:** when a PDF document is created.
	 * **Design:** read-only view of loaded state.
	 */
	public allFaces(): readonly LoadedReportFontFace[] {
		return this._faces;
	}

	/**
	 * `text` split into runs, each with the font family that can draw it.
	 *
	 * **How to use:** `for (const run of registry.segment(text)) draw(run.text, run.fontKey)`.
	 * **Where to use:** before measuring or drawing a string.
	 * **Design:** delegates to {@link segmentByScript} with this registry's families and glyph coverage.
	 */
	public segment(text: string): ScriptRun[] {
		return segmentByScript(
			text,
			(codePoint) => familyForCodePoint(this._families, codePoint),
			(fontKey, codePoint) => this._coverage.get(fontKey)?.hasGlyphForCodePoint(codePoint) === true,
		);
	}

	/**
	 * Parses one file and checks it is the single font of `family` that can draw the sample text.
	 *
	 * **Design:** validation helper of the constructor.
	 */
	private parse(path: string, bytes: Buffer, family: ReportFontFamily): Font {
		let parsed: ReturnType<typeof create>;
		try {
			parsed = create(bytes);
		} catch (error) {
			throw new ReportFontInvalidError(path, caughtValueMessage(CaughtValueSchema.safeParse(error).data));
		}
		if ("fonts" in parsed) {
			throw new ReportFontInvalidError(path, "a font collection, expected a single font");
		}
		if (parsed.familyName !== family.familyName) {
			throw new ReportFontInvalidError(path, `family "${parsed.familyName}", expected "${family.familyName}"`);
		}
		const missing = Array.from(family.sampleText).filter((character) => !WHITE_SPACE.test(character) && !parsed.hasGlyphForCodePoint(codePointOf(character)));
		if (missing.length > 0) {
			throw new ReportFontInvalidError(path, `no glyph for ${missing.join(" ")}`);
		}
		return parsed;
	}
}

/**
 * Builds a fresh {@link ReportFontRegistry} for each PDF export: a service boots without parsing fonts, and no parsed
 * font is kept between exports.
 *
 * **How to use:** `new PdfReportRenderer({ fonts: new ReportFontLoader(MY_FAMILIES), formatter })`.
 * **Where to use:** the composition root (a Nest factory provider, for instance).
 * **Design:** Factory (one registry per export); the families are injected (Dependency Inversion).
 */
export class ReportFontLoader {
	private readonly _families: readonly ReportFontFamily[];

	/**
	 * Keeps the families to load.
	 *
	 * **How to use:** see the class.
	 * **Where to use:** composition time.
	 * **Design:** constructor injection.
	 */
	public constructor(families: readonly ReportFontFamily[]) {
		this._families = families;
	}

	/**
	 * A freshly loaded and validated registry.
	 *
	 * **How to use:** `const fonts = loader.load();` at the start of one PDF export.
	 * **Where to use:** inside a PDF renderer.
	 * **Design:** Factory method.
	 */
	public load(): ReportFontRegistry {
		return new ReportFontRegistry(this._families);
	}
}
