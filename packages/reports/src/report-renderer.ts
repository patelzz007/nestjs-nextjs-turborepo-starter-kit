// ============================================
// report-renderer.ts — the format strategy port and the format → renderer registry
// ============================================
// Design: Strategy (one class per file format behind `ReportRenderer`) + a Registry checked once at composition time
// (Open/Closed: a new format is one renderer class plus one registry entry; the `Record` type makes a missing entry a
// compile error). Callers depend on `ReportRenderer`, never on a concrete format (Dependency Inversion).

import type { Readable } from "node:stream";

import type { Report } from "./report";

/**
 * The port every export format implements: lay one {@link Report} out as a file, streamed. A renderer never queries a
 * database and never recomputes a number — everything it shows is in the report.
 */
export interface ReportRenderer<TFormat extends string = string> {
	/** The format this renderer produces (`csv`, `xlsx`, `pdf`, …). */
	readonly format: TFormat;
	/** The file's bytes. A failure while streaming destroys the stream with the error. */
	render(report: Report): Readable;
}

/**
 * A renderer was registered under a format it does not produce — a wiring bug caught at boot.
 *
 * **How to use:** let it fail the boot; tests assert it with `toThrow(ReportRendererMismatchError)`.
 * **Where to use:** thrown only by {@link ReportRendererRegistry}.
 * **Design:** a typed error (Liskov: an `Error` callers can narrow with `instanceof`).
 */
export class ReportRendererMismatchError extends Error {
	/**
	 * Names the registry key and the format the renderer really produces.
	 *
	 * **How to use:** thrown by {@link ReportRendererRegistry}; never constructed by callers.
	 * **Where to use:** composition-time validation only.
	 * **Design:** a typed error (callers can `instanceof` it).
	 */
	public constructor(key: string, actual: string) {
		super(`The "${key}" report renderer produces "${actual}"`);
		this.name = "ReportRendererMismatchError";
	}
}

/** What {@link ReportRendererRegistry} is built from. */
export interface ReportRendererRegistryOptions<TFormat extends string> {
	/** Every format the product offers (e.g. its zod enum's `options`), checked against the renderers. */
	readonly formats: readonly TFormat[];
	/** One renderer per format. */
	readonly renderers: Readonly<Record<TFormat, ReportRenderer<TFormat>>>;
}

/**
 * The export format → renderer lookup, validated when built.
 *
 * **How to use:** `new ReportRendererRegistry({ formats: ExportFormatSchema.options, renderers: { csv, xlsx, pdf } }).rendererFor("pdf")`.
 * **Where to use:** the composition root of a product's export feature; inject it behind the product's own port.
 * **Design:** Registry + Strategy; Open/Closed (adding a format never edits a caller); fail-fast validation in the
 * constructor (a renderer filed under the wrong key never reaches a request).
 */
export class ReportRendererRegistry<TFormat extends string> {
	private readonly _renderers: Readonly<Record<TFormat, ReportRenderer<TFormat>>>;

	/**
	 * Checks every renderer produces the format it is filed under.
	 *
	 * **How to use:** see the class.
	 * **Where to use:** once, at composition time.
	 * **Design:** fail-fast constructor validation.
	 */
	public constructor(options: ReportRendererRegistryOptions<TFormat>) {
		for (const format of options.formats) {
			const renderer = options.renderers[format];
			if (renderer.format !== format) {
				throw new ReportRendererMismatchError(format, renderer.format);
			}
		}
		this._renderers = options.renderers;
	}

	/**
	 * The renderer of `format`.
	 *
	 * **How to use:** `registry.rendererFor(format).render(report)`.
	 * **Where to use:** the export use case, after authorization.
	 * **Design:** a total lookup (the `Record` type guarantees an entry).
	 */
	public rendererFor(format: TFormat): ReportRenderer<TFormat> {
		return this._renderers[format];
	}
}
