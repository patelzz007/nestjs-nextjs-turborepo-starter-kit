// ============================================
// report-stream.ts — the two ways a rendering library hands over its bytes, as one Readable
// ============================================
// Design: Adapter — a library that IS a stream (PDFKit) and a library that WRITES INTO a stream (write-excel-file)
// both become the `Readable` a `ReportRenderer` returns, failing with the library's own error.

import { PassThrough, type Readable, type Writable } from "node:stream";

import { z } from "zod";

/** What a failed export write fails its stream with: the write's own error (a library only ever rejects with one). */
const WriteFailureSchema = z.instanceof(Error).catch(new Error("The report could not be written"));

/**
 * `source` piped through a fresh stream that fails with `source`'s error.
 *
 * **How to use:** `const output = forwardedStream(pdfDocument); …draw…; pdfDocument.end(); return output;`.
 * **Where to use:** a renderer over a document that streams itself (PDFKit).
 * **Design:** Adapter.
 */
export function forwardedStream(source: Readable): PassThrough {
	const output = new PassThrough();
	source.on("error", (error: Error) => {
		output.destroy(error);
	});
	source.pipe(output);
	return output;
}

/**
 * A stream `write` fills; a rejected write destroys it with the error.
 *
 * **How to use:** `return writtenStream((output) => writeXlsxFile(sheets).toStream(output));`.
 * **Where to use:** a renderer over a library that writes into a stream it is given (write-excel-file).
 * **Design:** Adapter.
 */
export function writtenStream(write: (output: Writable) => Promise<void>): PassThrough {
	const output = new PassThrough();
	void fill(output, write);
	return output;
}

/**
 * Runs `write`, turning a rejection into a destroyed stream.
 *
 * **Design:** the error boundary of {@link writtenStream} (never throws).
 */
async function fill(output: PassThrough, write: (output: Writable) => Promise<void>): Promise<void> {
	try {
		await write(output);
	} catch (error) {
		output.destroy(WriteFailureSchema.parse(error));
	}
}
