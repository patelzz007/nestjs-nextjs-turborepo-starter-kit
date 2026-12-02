import { createHash } from "node:crypto";

import { ForbiddenException, NotFoundException } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { beforeEach, describe, expect, it } from "vitest";

import { FILE_ID, InMemoryObjectStorage, PDF_BYTES, storedFile } from "../../../../../../e2e/support/file-lifecycle-fakes";
import { RecordingPrisma } from "../../../../../../e2e/support/recording-prisma";
import { createTestTypedConfig } from "../../../../../../e2e/support/test-api-env";
import { LOCAL_UPLOAD_KEY_FIELD, LOCAL_UPLOAD_TOKEN_FIELD } from "../../../../../platform/infrastructure/storage/adapters/local/local-object-storage.adapter";
import { LocalTransferTokenService } from "../../../../../platform/infrastructure/storage/adapters/local/local-transfer-token.service";
import type { TenantTransactionService } from "../../../../../prisma/tenant-transaction.service";
import type { LocalUploadForm, LocalUploadPart } from "../../../application/ports/local-storage-transfer.port";
import { LocalStorageTransferService } from "../local-storage-transfer.service";

const CONTAINER = "local-private-bucket";
const ROW = storedFile({ status: "READY", scanStatus: "CLEAN" });
const PATH = ROW.storagePath;
const CHECKSUM = createHash("sha256").update(PDF_BYTES).digest("hex");
/** How long a test ticket lives. */
const TTL_SECONDS = 60;
/** A form field longer than any key or token. */
const OVERSIZED_FIELD = "x".repeat(4_097);
const VARIANT = {
	fileId: FILE_ID,
	kind: "LARGE",
	mimeType: "image/webp",
	storageProvider: "local",
	storageContainer: CONTAINER,
	storageBucket: CONTAINER,
	storagePath: "public/large.webp",
	objectRevision: null,
	objectGeneration: null,
};

async function* iterate(parts: readonly LocalUploadPart[]): AsyncIterable<LocalUploadPart> {
	for (const part of parts) {
		yield await Promise.resolve(part);
	}
}

function form(parts: readonly LocalUploadPart[], multipart = true): LocalUploadForm {
	return { isMultipart: (): boolean => multipart, parts: (): AsyncIterable<LocalUploadPart> => iterate(parts) };
}

function field(fieldname: string, value: string): LocalUploadPart {
	return { type: "field", fieldname, value };
}

function filePart(read: () => Promise<Buffer>, truncated = false): LocalUploadPart {
	return { type: "file", file: { truncated }, toBuffer: read };
}

describe("LocalStorageTransferService", () => {
	const config = createTestTypedConfig({ STORAGE_PROVIDER: "local" });
	const tokens = new LocalTransferTokenService();
	let prisma: RecordingPrisma;
	let storage: InMemoryObjectStorage;
	let transfer: LocalStorageTransferService;

	/** The request's own session: the work runs on the recording client (the HTTP layer binds the real one). */
	function boundSession(): Pick<TenantTransactionService, "withBoundSession"> {
		return { withBoundSession: <T>(_reason: string, work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> => work(prisma.client) };
	}

	beforeEach(() => {
		prisma = new RecordingPrisma();
		storage = new InMemoryObjectStorage();
		transfer = new LocalStorageTransferService(config, boundSession(), tokens, storage);
	});

	function downloadToken(overrides: { readonly path?: string; readonly disposition?: "inline" | "attachment" | null; readonly fileName?: string | null } = {}): string {
		return tokens.signDownload({ fileId: FILE_ID, container: CONTAINER, path: PATH, disposition: null, fileName: null, ...overrides }, TTL_SECONDS);
	}

	function uploadToken(overrides: { readonly fileId?: string; readonly container?: string; readonly maxBytes?: number } = {}): string {
		return tokens.signUpload(
			{ fileId: FILE_ID, container: CONTAINER, path: PATH, maxBytes: PDF_BYTES.length, mimeType: "application/pdf", checksumSha256: CHECKSUM, ...overrides },
			TTL_SECONDS,
		);
	}

	function uploadForm(token: string, file: LocalUploadPart, key: string = PATH): LocalUploadForm {
		return form([field(LOCAL_UPLOAD_KEY_FIELD, key), field(LOCAL_UPLOAD_TOKEN_FIELD, token), file]);
	}

	it("answers 404 for every route unless the local driver is active", async () => {
		const remote = new LocalStorageTransferService({ storage: config.storage, useLocalStorage: false }, boundSession(), tokens, storage);

		await expect(remote.download("token")).rejects.toBeInstanceOf(NotFoundException);
		await expect(remote.downloadPublic(FILE_ID)).rejects.toBeInstanceOf(NotFoundException);
		await expect(remote.downloadPublicVariant(FILE_ID, "LARGE")).rejects.toBeInstanceOf(NotFoundException);
		await expect(remote.upload(FILE_ID, form([]))).rejects.toBeInstanceOf(NotFoundException);
	});

	it("serves a private object for a valid token, with the token's name and disposition or the file's own", async () => {
		storage.put({ container: CONTAINER, path: PATH }, PDF_BYTES);
		prisma.answer("storedFile.findFirst", ROW);

		await expect(transfer.download(downloadToken())).resolves.toMatchObject({ mimeType: "application/pdf", disposition: "inline", fileName: "licence.pdf" });
		await expect(transfer.download(downloadToken({ disposition: "attachment", fileName: "copy.pdf" }))).resolves.toMatchObject({
			disposition: "attachment",
			fileName: "copy.pdf",
		});
	});

	it("refuses a forged token, and hides a file that is gone, not ready, moved or missing from storage", async () => {
		prisma.answer("storedFile.findFirst", null, storedFile({ status: "SCANNING" }), ROW, ROW);

		await expect(transfer.download("not-a-token")).rejects.toBeInstanceOf(ForbiddenException);
		await expect(transfer.download(downloadToken())).rejects.toBeInstanceOf(NotFoundException);
		await expect(transfer.download(downloadToken())).rejects.toBeInstanceOf(NotFoundException);
		await expect(transfer.download(downloadToken({ path: "elsewhere.pdf" }))).rejects.toBeInstanceOf(NotFoundException);
		await expect(transfer.download(downloadToken())).rejects.toBeInstanceOf(NotFoundException);
	});

	it("serves a ready public asset and its renditions, and nothing that is not there", async () => {
		storage.put({ container: CONTAINER, path: PATH }, PDF_BYTES);
		storage.put({ container: CONTAINER, path: VARIANT.storagePath }, PDF_BYTES);
		prisma.answer("storedFile.findFirst", ROW, null).answer("fileVariant.findFirst", VARIANT, null, { ...VARIANT, storagePath: "public/missing.webp" });

		await expect(transfer.downloadPublic(FILE_ID)).resolves.toMatchObject({ disposition: "inline", fileName: "licence.pdf" });
		await expect(transfer.downloadPublic(FILE_ID)).rejects.toBeInstanceOf(NotFoundException);
		await expect(transfer.downloadPublicVariant(FILE_ID, "LARGE")).resolves.toMatchObject({ mimeType: "image/webp", fileName: `${FILE_ID}-large.webp` });
		await expect(transfer.downloadPublicVariant(FILE_ID, "LARGE")).rejects.toBeInstanceOf(NotFoundException);
		await expect(transfer.downloadPublicVariant(FILE_ID, "LARGE")).rejects.toBeInstanceOf(NotFoundException);
	});

	it("stores the bytes of a pending upload that match its ticket exactly", async () => {
		prisma.answer("storedFile.findFirst", storedFile({ status: "PENDING", scanStatus: null }));

		await transfer.upload(
			FILE_ID,
			uploadForm(
				uploadToken(),
				filePart(() => Promise.resolve(PDF_BYTES)),
			),
		);

		expect(storage.has(CONTAINER, PATH)).toBe(true);
	});

	it("refuses a request that is no upload form, carries a bad field, has no file, or more than one", async () => {
		prisma.answer("storedFile.findFirst", storedFile({ status: "PENDING", scanStatus: null }));
		const bytes = filePart(() => Promise.resolve(PDF_BYTES));

		await expect(transfer.upload(FILE_ID, form([], false))).rejects.toMatchObject({ response: { error: "LOCAL_UPLOAD_NOT_MULTIPART" } });
		await expect(transfer.upload(FILE_ID, form([field(LOCAL_UPLOAD_KEY_FIELD, OVERSIZED_FIELD)]))).rejects.toMatchObject({
			response: { error: "LOCAL_UPLOAD_INVALID_FIELD" },
		});
		await expect(transfer.upload(FILE_ID, form([field(LOCAL_UPLOAD_KEY_FIELD, PATH)]))).rejects.toMatchObject({ response: { error: "LOCAL_UPLOAD_FILE_MISSING" } });
		await expect(transfer.upload(FILE_ID, form([field(LOCAL_UPLOAD_KEY_FIELD, PATH), field(LOCAL_UPLOAD_TOKEN_FIELD, uploadToken()), bytes, bytes]))).rejects.toMatchObject({
			response: { error: "LOCAL_UPLOAD_TOO_MANY_FILES" },
		});
	});

	it("refuses a missing or forged ticket, or one for another file, key or place", async () => {
		prisma.answer("storedFile.findFirst", storedFile({ status: "PENDING", scanStatus: null }));
		const bytes = filePart(() => Promise.resolve(PDF_BYTES));

		await expect(transfer.upload(FILE_ID, form([bytes]))).rejects.toMatchObject({ response: { error: "LOCAL_TRANSFER_TOKEN_INVALID" } });
		await expect(transfer.upload(FILE_ID, uploadForm(uploadToken({ fileId: "0b7c2a5e-6f1d-4c2e-9d3a-000000000000" }), bytes))).rejects.toMatchObject({
			response: { error: "LOCAL_UPLOAD_TICKET_MISMATCH" },
		});
		await expect(transfer.upload(FILE_ID, uploadForm(uploadToken(), bytes, "other/key.pdf"))).rejects.toMatchObject({ response: { error: "LOCAL_UPLOAD_TICKET_MISMATCH" } });
		await expect(transfer.upload(FILE_ID, uploadForm(uploadToken({ container: "another-bucket" }), bytes))).rejects.toMatchObject({
			response: { error: "LOCAL_UPLOAD_TICKET_MISMATCH" },
		});
	});

	it("answers a gone file as 404 and a completed one as 409", async () => {
		prisma.answer("storedFile.findFirst", null, ROW);
		const bytes = filePart(() => Promise.resolve(PDF_BYTES));

		await expect(transfer.upload(FILE_ID, uploadForm(uploadToken(), bytes))).rejects.toMatchObject({ response: { error: "FILE_NOT_FOUND" } });
		await expect(transfer.upload(FILE_ID, uploadForm(uploadToken(), bytes))).rejects.toMatchObject({ response: { error: "FILE_UPLOAD_ALREADY_COMPLETED" } });
	});

	it("refuses bytes past the size limit, of another size, checksum or type, and passes on a failed read", async () => {
		prisma.answer("storedFile.findFirst", storedFile({ status: "PENDING", scanStatus: null }));
		const html = Buffer.from("<html>".padEnd(PDF_BYTES.length, " "));

		await expect(
			transfer.upload(
				FILE_ID,
				uploadForm(
					uploadToken(),
					filePart(() => Promise.reject(new Error("file too large")), true),
				),
			),
		).rejects.toMatchObject({ response: { error: "FILE_TOO_LARGE" } });
		await expect(
			transfer.upload(
				FILE_ID,
				uploadForm(
					uploadToken(),
					filePart(() => Promise.reject(new Error("socket hang up"))),
				),
			),
		).rejects.toThrow("socket hang up");
		await expect(
			transfer.upload(
				FILE_ID,
				uploadForm(
					uploadToken({ maxBytes: 1 }),
					filePart(() => Promise.resolve(PDF_BYTES)),
				),
			),
		).rejects.toMatchObject({
			response: { error: "FILE_TOO_LARGE" },
		});
		await expect(
			transfer.upload(
				FILE_ID,
				uploadForm(
					uploadToken(),
					filePart(() => Promise.resolve(Buffer.from("short"))),
				),
			),
		).rejects.toMatchObject({
			response: { error: "FILE_SIZE_MISMATCH" },
		});
		await expect(
			transfer.upload(
				FILE_ID,
				uploadForm(
					uploadToken(),
					filePart(() => Promise.resolve(html)),
				),
			),
		).rejects.toMatchObject({ response: { error: "FILE_OBJECT_CHECKSUM_MISMATCH" } });
		const lyingTicket = tokens.signUpload(
			{
				fileId: FILE_ID,
				container: CONTAINER,
				path: PATH,
				maxBytes: html.length,
				mimeType: "application/pdf",
				checksumSha256: createHash("sha256").update(html).digest("hex"),
			},
			TTL_SECONDS,
		);
		await expect(
			transfer.upload(
				FILE_ID,
				uploadForm(
					lyingTicket,
					filePart(() => Promise.resolve(html)),
				),
			),
		).rejects.toMatchObject({ response: { error: "FILE_CONTENT_TYPE_MISMATCH" } });
	});
});
