import { Readable } from "node:stream";

import type { StorageObjectLocator } from "@workspace/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { EMPTY_SUCCESS_RESPONSE, RecordingS3Transport, type CannedS3Response } from "../../../../../../../e2e/support/s3-recording-transport";
import { sha256HexToBase64 } from "../../../utils/checksum.util";
import { StreamChunkSchema, streamChunkToBuffer } from "../../../utils/object-stream.util";
import { createS3Client } from "../s3-client.factory";
import { chunked, MULTIPART_PART_ATTEMPTS, S3ObjectStorageAdapter } from "../s3-object-storage.adapter";

const REGION = "ap-southeast-1";
const BUCKET = "app-test-private";
const LOCATOR: StorageObjectLocator = { provider: "s3", container: BUCKET, path: "backups/2026-10-26.dump.gz", revision: null };
const CHECKSUM_HEX = "a".repeat(64);
const HTTP_OK = 200;
const HTTP_NO_CONTENT = 204;
const HTTP_FORBIDDEN = 403;
const HTTP_NOT_FOUND = 404;

const ACCESS_DENIED: CannedS3Response = { statusCode: HTTP_FORBIDDEN, body: "<Error><Code>AccessDenied</Code><Message>Access Denied</Message></Error>" };
const NO_SUCH_KEY: CannedS3Response = { statusCode: HTTP_NOT_FOUND, body: "<Error><Code>NoSuchKey</Code><Message>The specified key does not exist.</Message></Error>" };
const NOT_FOUND_HEAD: CannedS3Response = { statusCode: HTTP_NOT_FOUND, body: "" };
const ABORTED: CannedS3Response = { statusCode: HTTP_NO_CONTENT, body: "" };

function started(uploadId: string | null): CannedS3Response {
	const id = uploadId === null ? "" : `<UploadId>${uploadId}</UploadId>`;
	return { statusCode: HTTP_OK, body: `<InitiateMultipartUploadResult><Bucket>${BUCKET}</Bucket><Key>${LOCATOR.path}</Key>${id}</InitiateMultipartUploadResult>` };
}

function partStored(etag: string | null): CannedS3Response {
	return { statusCode: HTTP_OK, body: "", headers: etag === null ? {} : { etag: `"${etag}"` } };
}

const COMPLETED: CannedS3Response = { statusCode: HTTP_OK, body: '<CompleteMultipartUploadResult><ETag>"final-etag"</ETag></CompleteMultipartUploadResult>' };

function adapterWith(...replies: readonly [CannedS3Response, ...CannedS3Response[]]): { adapter: S3ObjectStorageAdapter; transport: RecordingS3Transport } {
	const [first, ...rest] = replies;
	const transport = new RecordingS3Transport(first, ...rest);
	const adapter = new S3ObjectStorageAdapter(createS3Client({ region: REGION, requestHandler: transport }), { publicContainer: "app-test-public", cdnHost: "cdn.example" });
	return { adapter, transport };
}

/** Each request's method and query keys (without the SDK's own `x-id` operation tag). */
function methods(transport: RecordingS3Transport): string[] {
	return transport.requests.map(
		(request): string =>
			`${request.method} ${Object.keys(request.query)
				.filter((key: string): boolean => key !== "x-id")
				.sort()
				.join("&")}`,
	);
}

beforeEach((): void => {
	vi.stubEnv("AWS_PROFILE", undefined);
	vi.stubEnv("AWS_ACCESS_KEY_ID", "ASIATESTONLYROLEKEY1");
	vi.stubEnv("AWS_SECRET_ACCESS_KEY", "test-only-role-secret");
	vi.stubEnv("AWS_SESSION_TOKEN", "test-only-role-session-token");
});

afterEach((): void => {
	vi.unstubAllEnvs();
});

describe("S3ObjectStorageAdapter — writes", () => {
	it("puts a buffer encrypted with its metadata, answering the ETag as the revision, or none without one", async () => {
		const { adapter, transport } = adapterWith(partStored("put-etag"), EMPTY_SUCCESS_RESPONSE);

		await expect(adapter.upload({ locator: LOCATOR, buffer: Buffer.from("x"), mimeType: "application/pdf", metadata: { "file-id": "f-1" } })).resolves.toStrictEqual({
			locator: { ...LOCATOR, revision: "put-etag" },
			revision: "put-etag",
		});
		await expect(adapter.upload({ locator: LOCATOR, buffer: Buffer.from("x"), mimeType: "application/pdf" })).resolves.toStrictEqual({ locator: LOCATOR, revision: null });

		const [first, second] = transport.requests;
		expect(first?.headers).toMatchObject({ "x-amz-server-side-encryption": "AES256", "x-amz-meta-file-id": "f-1", "content-type": "application/pdf" });
		expect(second?.headers).not.toHaveProperty("x-amz-meta-file-id");
	});

	it("streams a multipart upload part by part and completes it with every part's ETag", async () => {
		const { adapter, transport } = adapterWith(started("up-1"), partStored("p1"), COMPLETED);

		const result = await adapter.uploadStream({
			locator: LOCATOR,
			stream: Readable.from([Buffer.from("dump")]),
			contentType: "application/gzip",
			metadata: { kind: "backup" },
		});

		expect(result).toStrictEqual({ locator: { ...LOCATOR, revision: "final-etag" }, revision: "final-etag", sizeBytes: 4 });
		expect(methods(transport)).toStrictEqual(["POST uploads", "PUT partNumber&uploadId", "POST uploadId"]);
		const [create] = transport.requests;
		expect(create?.headers).toMatchObject({ "x-amz-meta-kind": "backup", "x-amz-server-side-encryption": "AES256" });
	});

	it("completes an empty stream with no parts, and starts one without metadata", async () => {
		const { adapter, transport } = adapterWith(started("up-2"), COMPLETED);

		await expect(adapter.uploadStream({ locator: LOCATOR, stream: Readable.from([]), contentType: "application/gzip" })).resolves.toMatchObject({ sizeBytes: 0 });

		expect(methods(transport)).toStrictEqual(["POST uploads", "POST uploadId"]);
	});

	it("fails when S3 does not start the upload", async () => {
		const { adapter } = adapterWith(started(null));

		await expect(adapter.uploadStream({ locator: LOCATOR, stream: Readable.from([Buffer.from("x")]), contentType: "application/gzip" })).rejects.toThrow(
			"S3 did not start the multipart upload",
		);
	});

	it("retries a part that comes back without an ETag, then aborts the upload and fails", async () => {
		const { adapter, transport } = adapterWith(started("up-3"), partStored(null), partStored(null), partStored(null), ABORTED);

		await expect(adapter.uploadStream({ locator: LOCATOR, stream: Readable.from([Buffer.from("x")]), contentType: "application/gzip" })).rejects.toThrow(
			"S3 returned no ETag for part 1",
		);

		expect(methods(transport)).toStrictEqual(["POST uploads", ...Array.from({ length: MULTIPART_PART_ATTEMPTS }, (): string => "PUT partNumber&uploadId"), "DELETE uploadId"]);
	});

	it("passes on a part's refusal after its attempts, even when the abort itself fails", async () => {
		const { adapter, transport } = adapterWith(started("up-4"), ACCESS_DENIED);

		await expect(adapter.uploadStream({ locator: LOCATOR, stream: Readable.from([Buffer.from("x")]), contentType: "application/gzip" })).rejects.toThrow("Access Denied");

		expect(transport.requests).toHaveLength(1 + MULTIPART_PART_ATTEMPTS + 1);
	});
});

describe("S3ObjectStorageAdapter — reads", () => {
	it("reads an object's bytes, answers null for a missing key, and passes on a refusal", async () => {
		const { adapter } = adapterWith({ statusCode: HTTP_OK, body: "bytes" }, NO_SUCH_KEY, ACCESS_DENIED);

		await expect(adapter.getObject(LOCATOR)).resolves.toStrictEqual(Buffer.from("bytes"));
		await expect(adapter.getObject(LOCATOR)).resolves.toBeNull();
		await expect(adapter.getObject(LOCATOR)).rejects.toThrow("Access Denied");
	});

	it("streams an object, or answers null for a missing key", async () => {
		const { adapter } = adapterWith({ statusCode: HTTP_OK, body: "streamed" }, NO_SUCH_KEY);

		const stream = await adapter.getObjectStream(LOCATOR);
		const chunks: Buffer[] = [];
		for await (const chunk of stream ?? Readable.from([])) {
			chunks.push(streamChunkToBuffer(StreamChunkSchema.parse(chunk)));
		}

		expect(Buffer.concat(chunks).toString()).toBe("streamed");
		await expect(adapter.getObjectStream(LOCATOR)).resolves.toBeNull();
	});

	it("describes an object with its size, type, checksum and ETag, defaults for what S3 left out, and null for a missing key", async () => {
		const { adapter } = adapterWith(
			{
				statusCode: HTTP_OK,
				body: "",
				headers: { "content-length": "12", "content-type": "image/png", etag: '"head-etag"', "x-amz-checksum-sha256": sha256HexToBase64(CHECKSUM_HEX) },
			},
			{ statusCode: HTTP_OK, body: "" },
			NOT_FOUND_HEAD,
			ACCESS_DENIED,
		);

		await expect(adapter.headObject(LOCATOR)).resolves.toStrictEqual({ sizeBytes: 12, mimeType: "image/png", checksumSha256Hex: CHECKSUM_HEX, revision: "head-etag" });
		await expect(adapter.headObject(LOCATOR)).resolves.toStrictEqual({ sizeBytes: 0, mimeType: null, checksumSha256Hex: null, revision: null });
		await expect(adapter.headObject(LOCATOR)).resolves.toBeNull();
		await expect(adapter.headObject(LOCATOR)).rejects.toThrow();
	});

	it("deletes an object, and copies one without an ETag in the answer as no revision", async () => {
		const { adapter, transport } = adapterWith(EMPTY_SUCCESS_RESPONSE, { statusCode: HTTP_OK, body: "<CopyObjectResult></CopyObjectResult>" });

		await adapter.deleteObject(LOCATOR);
		await expect(adapter.copyObject(LOCATOR, { ...LOCATOR, path: "backups/copy.gz" })).resolves.toStrictEqual({
			locator: { ...LOCATOR, path: "backups/copy.gz", revision: null },
			revision: null,
		});

		expect(transport.requests.map((request) => request.method)).toStrictEqual(["DELETE", "PUT"]);
	});
});

describe("S3ObjectStorageAdapter — presigning", () => {
	it("names the file in a signed download's disposition only when both the disposition and the name are given", async () => {
		const { adapter } = adapterWith(EMPTY_SUCCESS_RESPONSE);
		const signed = async (input: Partial<Parameters<S3ObjectStorageAdapter["getSignedDownloadUrl"]>[0]>): Promise<URL> =>
			new URL(await adapter.getSignedDownloadUrl({ locator: LOCATOR, fileId: "f-1", expiresInSeconds: 60, ...input }));

		const named = await signed({ disposition: "attachment", fileName: 'menu "v2".pdf' });
		const unnamed = await signed({ disposition: "attachment" });
		const plain = await signed({});

		expect(named.searchParams.get("response-content-disposition")).toBe('attachment; filename="menu _v2_.pdf"');
		expect(unnamed.searchParams.has("response-content-disposition")).toBe(false);
		expect(plain.searchParams.has("response-content-disposition")).toBe(false);
		expect(plain.searchParams.get("X-Amz-Expires")).toBe("60");
	});

	it("issues an upload ticket with empty identity fields when the file has no metadata", async () => {
		const { adapter } = adapterWith(EMPTY_SUCCESS_RESPONSE);

		const ticket = await adapter.createBrowserUploadTicket({
			locator: LOCATOR,
			mimeType: "application/pdf",
			maxBytes: 1_000,
			checksumSha256: CHECKSUM_HEX,
			expiresInSeconds: 60,
		});

		expect(ticket.fields).toMatchObject({ "x-amz-meta-file-id": "", "x-amz-meta-category": "", "x-amz-meta-uploaded-by-id": "" });
	});
});

describe("chunked", () => {
	it("cuts a stream into parts of the size, the last one shorter, whatever the chunks it arrives in", async () => {
		const parts: string[] = [];
		for await (const part of chunked(Readable.from(["abcd", Buffer.from("ef"), "g"]), 2)) {
			parts.push(part.toString());
		}

		expect(parts).toStrictEqual(["ab", "cd", "ef", "g"]);
	});
});
