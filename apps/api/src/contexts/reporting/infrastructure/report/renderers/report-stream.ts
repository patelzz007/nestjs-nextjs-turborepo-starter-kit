import { PassThrough, type Readable, type Writable } from "node:stream";

import { z } from "zod";

/** What a failed export write fails its stream with: the write's own error (a library only ever rejects with one). */
const WriteFailureSchema = z.instanceof(Error).catch(new Error("The report could not be written"));

/** The stream an export returns for a document that streams itself (PDFKit): `source` piped through, failing with its error. */
export function forwardedStream(source: Readable): PassThrough {
	const output = new PassThrough();
	source.on("error", (error: Error) => {
		output.destroy(error);
	});
	source.pipe(output);
	return output;
}

/** The stream an export returns for a library that writes into a stream it is given (write-excel-file): a rejected write fails it. */
export function writtenStream(write: (output: Writable) => Promise<void>): PassThrough {
	const output = new PassThrough();
	void fill(output, write);
	return output;
}

async function fill(output: PassThrough, write: (output: Writable) => Promise<void>): Promise<void> {
	try {
		await write(output);
	} catch (error) {
		output.destroy(WriteFailureSchema.parse(error));
	}
}
