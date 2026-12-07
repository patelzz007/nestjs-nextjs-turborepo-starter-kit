import { createHash } from "node:crypto";
import { Readable } from "node:stream";

import { describe, expect, it } from "vitest";

import { digestStream, readStreamFully, readStreamPrefix, streamChunkToBuffer, StreamTooLargeError } from "../object-stream.util";

const CHUNKS: [Buffer, Buffer, Buffer] = [Buffer.from("%PDF-"), Buffer.from("1.7 "), Buffer.from("body")];

describe("streamChunkToBuffer", () => {
	it("keeps a Buffer, copies a plain byte array and encodes a string as UTF-8", () => {
		const buffer = Buffer.from("ab");

		expect(streamChunkToBuffer(buffer)).toBe(buffer);
		expect(streamChunkToBuffer(new Uint8Array([0x61, 0x62]))).toStrictEqual(buffer);
		expect(streamChunkToBuffer("é")).toStrictEqual(Buffer.from([0xc3, 0xa9]));
	});
});

describe("digestStream", () => {
	it("hashes and counts a multi-chunk stream exactly like the whole buffer", async () => {
		const whole = Buffer.concat(CHUNKS);

		await expect(digestStream(Readable.from(CHUNKS))).resolves.toEqual({
			sha256Hex: createHash("sha256").update(whole).digest("hex"),
			sizeBytes: whole.length,
		});
	});
});

describe("readStreamPrefix", () => {
	it("returns exactly the requested leading bytes across chunk boundaries and destroys the stream", async () => {
		const stream = Readable.from(CHUNKS);

		await expect(readStreamPrefix(stream, 7)).resolves.toEqual(Buffer.from("%PDF-1."));
		expect(stream.destroyed).toBe(true);
	});

	it("returns the whole object when it is shorter than the prefix", async () => {
		await expect(readStreamPrefix(Readable.from([Buffer.from("ab")]), 16)).resolves.toEqual(Buffer.from("ab"));
	});
});

describe("readStreamFully", () => {
	it("reads every chunk of a stream within the bound", async () => {
		await expect(readStreamFully(Readable.from(CHUNKS), Buffer.concat(CHUNKS).length)).resolves.toEqual(Buffer.concat(CHUNKS));
	});

	it("refuses a stream past the bound and releases it", async () => {
		const stream = Readable.from(CHUNKS);

		await expect(readStreamFully(stream, 6)).rejects.toBeInstanceOf(StreamTooLargeError);
		expect(stream.destroyed).toBe(true);
	});
});
