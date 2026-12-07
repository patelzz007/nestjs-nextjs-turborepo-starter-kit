import { Readable, type Writable } from "node:stream";

import { describe, expect, it } from "vitest";

import { ReportIntervalSchema, reportRowCounts, type Report } from "../report";
import { ReportRendererMismatchError, ReportRendererRegistry, type ReportRenderer } from "../report-renderer";
import { forwardedStream, writtenStream } from "../report-stream";
import { readAll } from "../testing/report-files";
import { buildFixtureReport } from "./fixtures/report-fixture";

type Format = "csv" | "pdf";
const FORMATS: readonly Format[] = ["csv", "pdf"];

/** A renderer of `format` that writes the report's subject key. */
function rendererOf(format: Format): ReportRenderer<Format> {
	return { format, render: (report: Report): Readable => Readable.from([`${format}:${report.subjectKey}`]) };
}

describe("ReportIntervalSchema", () => {
	it("accepts the three bucket widths a report draws, and nothing else", () => {
		expect(ReportIntervalSchema.options).toEqual(["day", "week", "month"]);
		expect(ReportIntervalSchema.safeParse("quarter").success).toBe(false);
	});
});

describe("reportRowCounts", () => {
	it("counts rows per table key", () => {
		expect(reportRowCounts(buildFixtureReport())).toStrictEqual({ series: 2, stores: 0 });
	});
});

describe("ReportRendererRegistry", () => {
	it("hands out the renderer of each format", async () => {
		const registry = new ReportRendererRegistry({ formats: FORMATS, renderers: { csv: rendererOf("csv"), pdf: rendererOf("pdf") } });

		expect(registry.rendererFor("pdf").format).toBe("pdf");
		await expect(readAll(registry.rendererFor("csv").render(buildFixtureReport()))).resolves.toStrictEqual(Buffer.from("csv:brew-and-bean-kl"));
	});

	it("refuses to build with a renderer filed under a format it does not produce", () => {
		expect(() => new ReportRendererRegistry({ formats: FORMATS, renderers: { csv: rendererOf("csv"), pdf: rendererOf("csv") } })).toThrow(ReportRendererMismatchError);
		expect(() => new ReportRendererRegistry({ formats: FORMATS, renderers: { csv: rendererOf("csv"), pdf: rendererOf("csv") } })).toThrow(
			'The "pdf" report renderer produces "csv"',
		);
	});
});

describe("report streams", () => {
	it("fails a forwarded stream with the error its source emits", async () => {
		const failure = new Error("pdf broke");
		const source = new Readable({ read: (): void => undefined });
		const output = forwardedStream(source);
		const failed = new Promise<Error>((resolve) => {
			output.on("error", resolve);
		});

		source.destroy(failure);

		await expect(failed).resolves.toBe(failure);
	});

	it("carries what a writer writes, and fails with the error a rejected write gives", async () => {
		const failure = new Error("xlsx broke");
		const written = writtenStream((output: Writable): Promise<void> => {
			output.end("bytes");
			return Promise.resolve();
		});
		const failed = writtenStream((): Promise<void> => Promise.reject(failure));
		const failedWith = new Promise<Error>((resolve) => {
			failed.on("error", resolve);
		});

		await expect(readAll(written)).resolves.toStrictEqual(Buffer.from("bytes"));
		await expect(failedWith).resolves.toBe(failure);
	});
});
