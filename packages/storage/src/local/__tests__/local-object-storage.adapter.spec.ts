import { mkdtemp, rm, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { digestStream } from "../../utils/object-stream.util";
import { LocalObjectStorageAdapter, type LocalObjectStorageOptions, type LocalStorageRoutes } from "../local-object-storage.adapter";
import { InvalidLocalObjectPathError } from "../local-object-path";
import { LocalTransferTokenService } from "../local-transfer-tokens";

const FILE_ID = "550e8400-e29b-41d4-a716-446655440000";
const LOCATOR = { provider: "local", container: "local-private-bucket", path: "kyb/doc 1.pdf" } satisfies { provider: "local"; container: string; path: string };
const TTL_SECONDS = 60;
const MAX_BYTES = 1_024;
const CHECKSUM = "a".repeat(64);
const STORED_BYTES = 8;
const STREAMED_BYTES = 4;

/** A product's routes, as plain strings so every assertion reads the exact URL. */
const ROUTES: LocalStorageRoutes = {
	downloadEndpoint: (): string => "https://api.example.com/files/local-download",
	uploadEndpoint: (fileId: string): string => `https://api.example.com/files/${fileId}/local-upload`,
	publicAssetPath: (fileId: string, variant: string | undefined): string => (variant === undefined ? `/files/${fileId}/public` : `/files/${fileId}/${variant}/public`),
};

describe("LocalObjectStorageAdapter", () => {
	let root: string;
	let tokens: LocalTransferTokenService;

	function adapterAt(folder: string, overrides: Partial<LocalObjectStorageOptions> = {}): LocalObjectStorageAdapter {
		return new LocalObjectStorageAdapter({ root: folder, tokens, routes: ROUTES, ...overrides });
	}

	beforeEach(async () => {
		root = await mkdtemp(join(tmpdir(), "local-storage-"));
		tokens = new LocalTransferTokenService();
	});

	afterEach(async () => {
		await rm(root, { recursive: true, force: true });
	});

	it("issues download links on the product's endpoint carrying a signed token bound to the file, container and key", async () => {
		const url = new URL(
			await adapterAt(root).getSignedDownloadUrl({ locator: LOCATOR, fileId: FILE_ID, expiresInSeconds: TTL_SECONDS, disposition: "attachment", fileName: "doc.pdf" }),
		);

		expect(`${url.origin}${url.pathname}`).toBe("https://api.example.com/files/local-download");
		expect([...url.searchParams.keys()]).toEqual(["token"]);
		expect(tokens.verifyDownload(url.searchParams.get("token") ?? "")).toMatchObject({
			fileId: FILE_ID,
			container: LOCATOR.container,
			path: LOCATOR.path,
			disposition: "attachment",
			fileName: "doc.pdf",
		});
	});

	it("signs a download without a disposition or file name as null ones", async () => {
		const url = new URL(await adapterAt(root).getSignedDownloadUrl({ locator: LOCATOR, fileId: FILE_ID, expiresInSeconds: TTL_SECONDS }));

		expect(tokens.verifyDownload(url.searchParams.get("token") ?? "")).toMatchObject({ disposition: null, fileName: null });
	});

	it("issues upload tickets whose only fields are the key and a signed upload token", async () => {
		const ticket = await adapterAt(root).createBrowserUploadTicket({
			locator: LOCATOR,
			mimeType: "application/pdf",
			maxBytes: MAX_BYTES,
			checksumSha256: CHECKSUM,
			expiresInSeconds: TTL_SECONDS,
			metadata: { fileId: FILE_ID },
		});

		expect(ticket.method).toBe("POST_MULTIPART");
		expect(ticket.uploadUrl).toBe(`https://api.example.com/files/${FILE_ID}/local-upload`);
		expect(Object.keys(ticket.fields ?? {})).toEqual(["key", "token"]);
		expect(tokens.verifyUpload(ticket.fields?.token ?? "")).toMatchObject({ fileId: FILE_ID, path: LOCATOR.path, maxBytes: MAX_BYTES, mimeType: "application/pdf" });
	});

	it("asks the product to admit the upload's media type before signing, and signs what it returns", async () => {
		const admitted: string[] = [];
		const adapter = adapterAt(root, {
			admitUploadMimeType: (mimeType: string): string => {
				admitted.push(mimeType);
				if (mimeType !== "application/pdf") {
					throw new Error(`not admitted: ${mimeType}`);
				}
				return mimeType;
			},
		});
		const input = { locator: LOCATOR, maxBytes: MAX_BYTES, checksumSha256: CHECKSUM, expiresInSeconds: TTL_SECONDS, metadata: { fileId: FILE_ID } };

		await expect(adapter.createBrowserUploadTicket({ ...input, mimeType: "application/x-msdownload" })).rejects.toThrow("not admitted: application/x-msdownload");
		await expect(adapter.createBrowserUploadTicket({ ...input, mimeType: "application/pdf" })).resolves.toMatchObject({ method: "POST_MULTIPART" });
		expect(admitted).toEqual(["application/x-msdownload", "application/pdf"]);
	});

	it("refuses to read, stream, write or sign anything outside its root", async () => {
		await writeFile(join(root, "secret.env"), "JWT_ACCESS_SECRET=leak");
		const adapter = adapterAt(join(root, "objects"));
		const escaping = { provider: "local", container: "local-private-bucket", path: "../../secret.env" } satisfies typeof LOCATOR;

		await expect(adapter.getObject(escaping)).rejects.toThrow(InvalidLocalObjectPathError);
		await expect(adapter.getObjectStream(escaping)).rejects.toThrow(InvalidLocalObjectPathError);
		await expect(adapter.upload({ locator: escaping, buffer: Buffer.from("x"), mimeType: "application/pdf" })).rejects.toThrow(InvalidLocalObjectPathError);
		await expect(adapter.getSignedDownloadUrl({ locator: escaping, fileId: FILE_ID, expiresInSeconds: TTL_SECONDS })).rejects.toThrow(InvalidLocalObjectPathError);
		await expect(
			adapter.createBrowserUploadTicket({
				locator: escaping,
				mimeType: "application/pdf",
				maxBytes: MAX_BYTES,
				checksumSha256: CHECKSUM,
				expiresInSeconds: TTL_SECONDS,
				metadata: { fileId: FILE_ID },
			}),
		).rejects.toThrow(InvalidLocalObjectPathError);
	});

	it("returns null for a missing object and streams an existing one", async () => {
		const adapter = adapterAt(root);
		await expect(adapter.getObjectStream(LOCATOR)).resolves.toBeNull();
		await expect(adapter.headObject(LOCATOR)).resolves.toBeNull();

		await mkdir(join(root, "local-private-bucket", "kyb"), { recursive: true });
		await writeFile(join(root, "local-private-bucket", "kyb", "doc 1.pdf"), "%PDF-1.7");
		const stream = await adapter.getObjectStream(LOCATOR);

		expect(stream).not.toBeNull();
		if (stream !== null) {
			await expect(digestStream(stream)).resolves.toMatchObject({ sizeBytes: STORED_BYTES });
		}
		await expect(adapter.headObject(LOCATOR)).resolves.toMatchObject({ sizeBytes: STORED_BYTES, mimeType: null });
	});

	it("publishes public assets through the product's route by file id (and rendition), never by raw object path", async () => {
		const adapter = adapterAt(root);

		await expect(adapter.publishAsset({ locator: LOCATOR, fileId: FILE_ID, mimeType: "image/png", fileName: "a.png" })).resolves.toEqual({
			publicUrl: `/files/${FILE_ID}/public`,
			revision: null,
		});
		await expect(
			adapter.publishAsset({ locator: { ...LOCATOR, revision: "rev-1" }, fileId: FILE_ID, mimeType: "image/webp", fileName: "a.png", variant: "THUMBNAIL" }),
		).resolves.toEqual({ publicUrl: `/files/${FILE_ID}/THUMBNAIL/public`, revision: "rev-1" });
	});

	it("writes, streams, copies and deletes objects on disk, each revision derived from the content", async () => {
		const adapter = adapterAt(root);
		const copy = { ...LOCATOR, path: "kyb/copy.pdf" };
		const streamed = { ...LOCATOR, path: "backups/dump.gz" };

		const uploaded = await adapter.upload({ locator: LOCATOR, buffer: Buffer.from("%PDF-1.7"), mimeType: "application/pdf" });
		const written = await adapter.uploadStream({ locator: streamed, stream: Readable.from([Buffer.from("dump")]), contentType: "application/gzip" });
		const copied = await adapter.copyObject(LOCATOR, copy);

		expect(uploaded.revision).toMatch(/^[0-9a-f]{16}$/u);
		expect(copied.revision).toBe(uploaded.revision);
		expect(written.sizeBytes).toBe(STREAMED_BYTES);
		await expect(adapter.getObject(copy)).resolves.toStrictEqual(Buffer.from("%PDF-1.7"));
		await adapter.deleteObject(copy);
		await adapter.deleteObject(copy);
		await expect(adapter.getObject(copy)).resolves.toBeNull();
		await expect(adapter.unpublishAsset()).resolves.toStrictEqual({ cachedObjectKeys: [] });
	});

	it("passes on a filesystem failure that is not a missing file, and refuses an upload ticket without a file id", async () => {
		const adapter = adapterAt(root);
		await mkdir(join(root, "local-private-bucket", "kyb", "doc 1.pdf"), { recursive: true });

		await expect(adapter.getObject(LOCATOR)).rejects.toThrow(/EISDIR/u);
		await expect(adapter.getObjectStream(LOCATOR)).resolves.toBeNull();
		await expect(
			adapter.createBrowserUploadTicket({ locator: LOCATOR, mimeType: "application/pdf", maxBytes: MAX_BYTES, checksumSha256: CHECKSUM, expiresInSeconds: TTL_SECONDS }),
		).rejects.toThrow("Local upload tickets are bound to a file id (metadata.fileId)");
	});
});
