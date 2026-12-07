import { createHash } from "node:crypto";
import type { Readable } from "node:stream";

import { z } from "zod";

/** What a byte stream may yield (Node streams yield Buffers; object-mode sources may yield strings). */
export const StreamChunkSchema = z.union([z.instanceof(Uint8Array), z.string()]);

export type StreamChunk = z.output<typeof StreamChunkSchema>;

/**
 * Normalizes one validated chunk from a byte stream (string chunks are encoded as UTF-8).
 *
 * **How to use:** `const buffer = streamChunkToBuffer(StreamChunkSchema.parse(chunk))`.
 * **Where to use:** every `for await (const chunk of stream)` over an object stream.
 * **Design:** pure normaliser behind a zod boundary (no runtime `typeof`).
 */
export function streamChunkToBuffer(chunk: StreamChunk): Buffer {
	const asString = z.string().safeParse(chunk);
	if (asString.success) {
		return Buffer.from(asString.data, "utf8");
	}
	return Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
}

/**
 * Streams an object through SHA-256 and counts its bytes — constant memory regardless of object size.
 *
 * **How to use:** `const { sha256Hex, sizeBytes } = await digestStream(stream)`.
 * **Where to use:** verifying an uploaded object against its declared checksum and size.
 * **Design:** streaming fold (constant memory).
 */
export async function digestStream(stream: Readable): Promise<{ readonly sha256Hex: string; readonly sizeBytes: number }> {
	const hash = createHash("sha256");
	let sizeBytes = 0;
	for await (const chunk of stream) {
		const buffer = streamChunkToBuffer(StreamChunkSchema.parse(chunk));
		hash.update(buffer);
		sizeBytes += buffer.length;
	}
	return { sha256Hex: hash.digest("hex"), sizeBytes };
}

/**
 * Reads at most `length` leading bytes, then releases the stream.
 *
 * **How to use:** `const head = await readStreamPrefix(stream, MAGIC_BYTES_LENGTH)`.
 * **Where to use:** sniffing a file's type from its first bytes.
 * **Design:** bounded read that always releases the source (`finally`).
 */
export async function readStreamPrefix(stream: Readable, length: number): Promise<Buffer> {
	const chunks: Buffer[] = [];
	let collected = 0;
	try {
		for await (const chunk of stream) {
			const buffer = streamChunkToBuffer(StreamChunkSchema.parse(chunk));
			chunks.push(buffer);
			collected += buffer.length;
			if (collected >= length) {
				break;
			}
		}
	} finally {
		stream.destroy();
	}
	return Buffer.concat(chunks).subarray(0, length);
}

/**
 * The stream held more bytes than the caller allows.
 *
 * **How to use:** `catch (error) { if (error instanceof StreamTooLargeError) … }`.
 * **Where to use:** thrown by {@link readStreamFully}.
 * **Design:** named error type carrying the bound.
 */
export class StreamTooLargeError extends Error {
	/** The bound that was exceeded. */
	public readonly maxBytes: number;

	/**
	 * Names the bound in the message.
	 *
	 * **How to use:** `throw new StreamTooLargeError(maxBytes)`.
	 * **Where to use:** {@link readStreamFully}.
	 * **Design:** plain `Error` subclass (Liskov-safe).
	 */
	public constructor(maxBytes: number) {
		super(`The object is larger than ${String(maxBytes)} bytes`);
		this.name = "StreamTooLargeError";
		this.maxBytes = maxBytes;
	}
}

/**
 * Reads a whole stream into memory — refused past `maxBytes` (the stream is released), so a caller's bound always holds.
 *
 * **How to use:** `const bytes = await readStreamFully(stream, IMAGE_MAX_BYTES)`.
 * **Where to use:** small objects that must be processed in memory (images for rendering).
 * **Design:** bounded read (fails fast; memory never exceeds the caller's limit).
 */
export async function readStreamFully(stream: Readable, maxBytes: number): Promise<Buffer> {
	const chunks: Buffer[] = [];
	let collected = 0;
	for await (const chunk of stream) {
		const buffer = streamChunkToBuffer(StreamChunkSchema.parse(chunk));
		collected += buffer.length;
		if (collected > maxBytes) {
			stream.destroy();
			throw new StreamTooLargeError(maxBytes);
		}
		chunks.push(buffer);
	}
	return Buffer.concat(chunks);
}
