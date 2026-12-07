import type { Readable } from "node:stream";

import type { StorageObjectLocator } from "../contracts";

// Media types are plain strings here: which types a product accepts (and checks against the file's bytes) is the
// product's rule, applied before an object reaches storage. Storage only records the type it is given.

export interface StorageUploadInput {
	readonly locator: StorageObjectLocator;
	readonly buffer: Buffer;
	readonly mimeType: string;
	readonly metadata?: Readonly<Record<string, string>>;
}

/**
 * A large private object written from a stream (a database backup): never held in memory whole.
 * Providers that support it upload in parts and retry only a failed part.
 */
export interface StorageStreamUploadInput {
	readonly locator: StorageObjectLocator;
	readonly stream: Readable;
	/** Any media type: a stream upload is not a user document, so it is not limited to the product's document types. */
	readonly contentType: string;
	readonly metadata?: Readonly<Record<string, string>>;
}

/** What a stream upload wrote. */
export interface StorageStreamUploadResult extends StorageUploadResult {
	readonly sizeBytes: number;
}

export interface StorageUploadResult {
	readonly locator: StorageObjectLocator;
	readonly revision: string | null;
}

export interface StorageSignedUrlInput {
	readonly locator: StorageObjectLocator;
	/** File the URL is issued for; providers that sign their own URLs bind the signature to it. */
	readonly fileId: string;
	readonly expiresInSeconds: number;
	readonly disposition?: "inline" | "attachment";
	readonly fileName?: string;
}

export interface StorageBrowserUploadTicketInput {
	readonly locator: StorageObjectLocator;
	readonly mimeType: string;
	readonly maxBytes: number;
	readonly checksumSha256: string;
	readonly expiresInSeconds: number;
	readonly metadata?: Readonly<Record<string, string>>;
}

export interface StorageBrowserUploadTicketResult {
	readonly method: "POST_MULTIPART" | "PUT";
	readonly uploadUrl: string;
	readonly fields?: Readonly<Record<string, string>>;
	readonly headers?: Readonly<Record<string, string>>;
}

export interface StorageHeadObjectResult {
	readonly sizeBytes: number;
	readonly mimeType: string | null;
	readonly checksumSha256Hex: string | null;
	readonly revision: string | null;
}

/** Provider-neutral private object storage port. */
export interface ObjectStorage {
	upload(input: StorageUploadInput): Promise<StorageUploadResult>;
	/** Writes a large object from a stream, in parts where the provider supports it (only a failed part is retried). */
	uploadStream(input: StorageStreamUploadInput): Promise<StorageStreamUploadResult>;
	getObject(locator: StorageObjectLocator): Promise<Buffer | null>;
	/**
	 * Streams the object's bytes without buffering the whole object in memory.
	 * `null` only when the object does not exist; every other provider failure is thrown.
	 */
	getObjectStream(locator: StorageObjectLocator): Promise<Readable | null>;
	deleteObject(locator: StorageObjectLocator): Promise<void>;
	copyObject(source: StorageObjectLocator, destination: StorageObjectLocator): Promise<StorageUploadResult>;
	getSignedDownloadUrl(input: StorageSignedUrlInput): Promise<string>;
	createBrowserUploadTicket(input: StorageBrowserUploadTicketInput): Promise<StorageBrowserUploadTicketResult>;
	headObject(locator: StorageObjectLocator): Promise<StorageHeadObjectResult | null>;
}
