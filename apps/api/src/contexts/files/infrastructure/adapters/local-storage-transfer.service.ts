import { createHash } from "node:crypto";

import { BadRequestException, ConflictException, ForbiddenException, NotFoundException, PayloadTooLargeException } from "@nestjs/common";
import type { FileVariant, StoredFile } from "@prisma/client";
import { FILE_CATEGORY_POLICIES, getFileCategoryPolicy, type FileCategoryPolicy, type FileDownloadDisposition, type FileVariantKind } from "@workspace/shared";
import { z } from "zod";

import type { TypedConfigService } from "../../../../config/typed-config.service";
import { LOCAL_UPLOAD_KEY_FIELD, LOCAL_UPLOAD_TOKEN_FIELD } from "../../../../platform/infrastructure/storage/adapters/local/local-object-storage.adapter";
import type { LocalTransferTokenService, LocalUploadTokenPayload } from "../../../../platform/infrastructure/storage/adapters/local/local-transfer-token.service";
import type { ObjectStorage } from "../../../../platform/infrastructure/storage/domain/object-storage.port";
import { uploadMimeRejection } from "../../../../platform/infrastructure/storage/utils/magic-bytes.util";
import { locatorFromFileVariant, locatorFromStoredFile } from "../../../../platform/infrastructure/storage/utils/storage-locator.util";
import type { TenantTransactionService } from "../../../../prisma/tenant-transaction.service";
import type { LocalObjectDownload, LocalStorageTransferPort, LocalUploadForm, LocalUploadPart } from "../../application/ports/local-storage-transfer.port";

/** Largest object any category accepts — the hard multipart limit before the ticket's own limit is known. */
const LARGEST_UPLOAD_BYTES: number = Math.max(...Object.values(FILE_CATEGORY_POLICIES).map((policy: FileCategoryPolicy): number => policy.maxBytes));
/** A local upload form carries exactly the key field, the token field and one file. */
const LOCAL_UPLOAD_FIELD_COUNT = 2;
/** A form field value (object key or token); bounded so a field cannot be used to exhaust memory. */
const FormFieldValueSchema = z.string().max(4_096);

/**
 * {@link LocalStorageTransferPort} for the local driver (see
 * LocalTransferTokenService for the capability tokens). The routes name
 * `files.local_object.read` or `files.local_variant.read` (the browser calls
 * them with a signed ticket, like a presigned URL), so the rows are read on
 * the request's own session. Built by FilesModule.
 */
export class LocalStorageTransferService implements LocalStorageTransferPort {
	public constructor(
		private readonly config: Pick<TypedConfigService, "storage" | "useLocalStorage">,
		private readonly transactions: Pick<TenantTransactionService, "withBoundSession">,
		private readonly tokens: Pick<LocalTransferTokenService, "verifyDownload" | "verifyUpload">,
		private readonly storage: ObjectStorage,
	) {}

	/** Serves a private object for a valid download token whose file is still READY at the same key. */
	public async download(token: string): Promise<LocalObjectDownload> {
		this.assertEnabled();
		const payload = this.verify((): ReturnType<LocalTransferTokenService["verifyDownload"]> => this.tokens.verifyDownload(token));
		const file = await this.findLive(payload.fileId);
		if (file?.status !== "READY" || !this.isAtLocation(file, payload.container, payload.path)) {
			throw new NotFoundException({ message: "File not found", error: "FILE_NOT_FOUND" });
		}
		return this.open(file, payload.disposition ?? "inline", payload.fileName ?? file.originalName);
	}

	/** Serves a READY public asset by id (what `publishAsset` links to). */
	public async downloadPublic(fileId: string): Promise<LocalObjectDownload> {
		this.assertEnabled();
		const file = await this.transactions.withBoundSession("Read a public stored file", (tx) =>
			tx.storedFile.findFirst({ where: { id: fileId, isDeleted: false, status: "READY", visibility: "PUBLIC" } }),
		);
		if (file === null) {
			throw new NotFoundException({ message: "File not found", error: "FILE_NOT_FOUND" });
		}
		return this.open(file, "inline", file.originalName);
	}

	/** A published rendition of a READY public file (e.g. a reward image's 1280-wide WebP). */
	public async downloadPublicVariant(fileId: string, kind: FileVariantKind): Promise<LocalObjectDownload> {
		this.assertEnabled();
		const variant: FileVariant | null = await this.transactions.withBoundSession("Read a public file rendition", (tx) =>
			tx.fileVariant.findFirst({
				where: { fileId, kind, isDeleted: false, file: { isDeleted: false, status: "READY", visibility: "PUBLIC" } },
			}),
		);
		if (variant === null) {
			throw new NotFoundException({ message: "File not found", error: "FILE_NOT_FOUND" });
		}
		const stream = await this.storage.getObjectStream(locatorFromFileVariant(variant, this.config.storage.provider));
		if (stream === null) {
			throw new NotFoundException({ message: "File not found", error: "FILE_NOT_FOUND" });
		}
		return { stream, mimeType: variant.mimeType, disposition: "inline", fileName: `${fileId}-${kind.toLowerCase()}.webp` };
	}

	/**
	 * Accepts the browser's multipart POST for a PENDING file. The form must
	 * carry the ticket's key and token BEFORE the file part, so the token is
	 * verified before a single file byte is buffered. The bytes must match the
	 * ticket exactly: size, SHA-256 and magic bytes of the declared type.
	 */
	public async upload(fileId: string, request: LocalUploadForm): Promise<void> {
		this.assertEnabled();
		if (!request.isMultipart()) {
			throw new BadRequestException({ message: "Expected multipart/form-data request", error: "LOCAL_UPLOAD_NOT_MULTIPART" });
		}

		const fields = new Map<string, string>();
		let stored = false;
		for await (const part of request.parts({ limits: { files: 1, fields: LOCAL_UPLOAD_FIELD_COUNT, fileSize: LARGEST_UPLOAD_BYTES } })) {
			if (part.type === "field") {
				const value = FormFieldValueSchema.safeParse(part.value);
				if (!value.success) {
					throw new BadRequestException({ message: `Invalid form field ${part.fieldname}`, error: "LOCAL_UPLOAD_INVALID_FIELD" });
				}
				fields.set(part.fieldname, value.data);
				continue;
			}
			if (stored) {
				throw new BadRequestException({ message: "Exactly one file is accepted", error: "LOCAL_UPLOAD_TOO_MANY_FILES" });
			}
			const ticket = this.verify((): LocalUploadTokenPayload => this.tokens.verifyUpload(fields.get(LOCAL_UPLOAD_TOKEN_FIELD) ?? ""));
			const file = await this.requireUploadTarget(fileId, ticket, fields.get(LOCAL_UPLOAD_KEY_FIELD));
			await this.store(file, ticket, await this.readFilePart(part, ticket));
			stored = true;
		}
		if (!stored) {
			throw new BadRequestException({ message: "Missing upload file", error: "LOCAL_UPLOAD_FILE_MISSING" });
		}
	}

	private async requireUploadTarget(fileId: string, ticket: LocalUploadTokenPayload, key: string | undefined): Promise<StoredFile> {
		if (ticket.fileId !== fileId || key !== ticket.path) {
			throw new ForbiddenException({ message: "Upload ticket does not match this file", error: "LOCAL_UPLOAD_TICKET_MISMATCH" });
		}
		const file = await this.findLive(fileId);
		if (file === null) {
			throw new NotFoundException({ message: "File not found", error: "FILE_NOT_FOUND" });
		}
		// Completed uploads have moved to their final key, so the state is checked first: a late replay is a 409.
		if (file.status !== "PENDING") {
			throw new ConflictException({ message: "Upload already completed", error: "FILE_UPLOAD_ALREADY_COMPLETED" });
		}
		if (!this.isAtLocation(file, ticket.container, ticket.path)) {
			throw new ForbiddenException({ message: "Upload ticket does not match this file", error: "LOCAL_UPLOAD_TICKET_MISMATCH" });
		}
		return file;
	}

	private async readFilePart(part: Extract<LocalUploadPart, { readonly type: "file" }>, ticket: LocalUploadTokenPayload): Promise<Buffer> {
		let buffer: Buffer;
		try {
			buffer = await part.toBuffer();
		} catch (error) {
			if (part.file.truncated) {
				throw new PayloadTooLargeException({ message: "File exceeds maximum allowed size", error: "FILE_TOO_LARGE" });
			}
			throw error;
		}
		if (buffer.length > ticket.maxBytes) {
			throw new PayloadTooLargeException({ message: "File exceeds maximum allowed size", error: "FILE_TOO_LARGE" });
		}
		return buffer;
	}

	private async store(file: StoredFile, ticket: LocalUploadTokenPayload, buffer: Buffer): Promise<void> {
		if (buffer.length !== file.sizeBytes) {
			throw new BadRequestException({ message: "Uploaded size mismatch", error: "FILE_SIZE_MISMATCH" });
		}
		if (createHash("sha256").update(buffer).digest("hex") !== ticket.checksumSha256) {
			throw new BadRequestException({ message: "Object checksum mismatch", error: "FILE_OBJECT_CHECKSUM_MISMATCH" });
		}
		const rejection = uploadMimeRejection(buffer, ticket.mimeType, getFileCategoryPolicy(file.category).allowedMimeTypes);
		if (rejection !== null) {
			throw new BadRequestException({ message: rejection.message, error: "FILE_CONTENT_TYPE_MISMATCH" });
		}
		await this.storage.upload({ locator: locatorFromStoredFile(file, this.config.storage.provider), buffer, mimeType: ticket.mimeType });
	}

	private async open(file: StoredFile, disposition: FileDownloadDisposition, fileName: string): Promise<LocalObjectDownload> {
		const stream = await this.storage.getObjectStream(locatorFromStoredFile(file, this.config.storage.provider));
		if (stream === null) {
			throw new NotFoundException({ message: "File not found", error: "FILE_NOT_FOUND" });
		}
		return { stream, mimeType: file.mimeType, disposition, fileName };
	}

	private async findLive(fileId: string): Promise<StoredFile | null> {
		return this.transactions.withBoundSession("Read a live stored file for a local transfer", (tx) => tx.storedFile.findFirst({ where: { id: fileId, isDeleted: false } }));
	}

	private isAtLocation(file: StoredFile, container: string, path: string): boolean {
		const locator = locatorFromStoredFile(file, this.config.storage.provider);
		return locator.container === container && locator.path === path;
	}

	/**
	 * An invalid, forged or expired capability is a 403 — the caller holds no valid grant. Verification fails only with
	 * a `LocalTransferTokenError` (a malformed, mis-signed, expired or wrong-operation token), so every failure is
	 * answered the same way: fail closed.
	 */
	private verify<TPayload>(verification: () => TPayload): TPayload {
		try {
			return verification();
		} catch (error) {
			throw new ForbiddenException({ message: "Invalid or expired transfer token", error: "LOCAL_TRANSFER_TOKEN_INVALID" }, { cause: error });
		}
	}

	/** The routes exist only for the local driver; for remote providers they are simply not there. */
	private assertEnabled(): void {
		if (!this.config.useLocalStorage) {
			throw new NotFoundException({ message: "Local storage transfer is not enabled", error: "LOCAL_STORAGE_DISABLED" });
		}
	}
}
