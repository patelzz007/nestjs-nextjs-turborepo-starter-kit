// ============================================
// local/local-object-storage.adapter.ts — object storage on the local disk (development)
// ============================================
// Design: Adapter (the filesystem behind the kit's `ObjectStorage` + `PublicDelivery` ports — LSP: a drop-in for the
// S3 and Firebase drivers). What only the product knows comes in through `LocalObjectStorageOptions` (DIP): where its
// transfer endpoints live (`LocalStorageRoutes`) and which media types it admits for upload.

import { createHash } from "node:crypto";
import { createReadStream, createWriteStream, type Stats } from "node:fs";
import { copyFile, mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

import { z } from "zod";

import type { StorageObjectLocator } from "../contracts";
import type {
	ObjectStorage,
	StorageBrowserUploadTicketInput,
	StorageBrowserUploadTicketResult,
	StorageHeadObjectResult,
	StorageSignedUrlInput,
	StorageStreamUploadInput,
	StorageStreamUploadResult,
	StorageUploadInput,
	StorageUploadResult,
} from "../ports/object-storage.port";
import type { PublicAssetPublicationInput, PublicAssetPublicationResult, PublicAssetWithdrawalResult, PublicDelivery } from "../ports/public-delivery.port";
import { digestStream } from "../utils/object-stream.util";
import { resolveLocalObjectPath } from "./local-object-path";
import type { LocalTransferTokenService } from "./local-transfer-tokens";

/** Length of the content-derived revision id (hex characters of the SHA-256). */
const REVISION_HEX_LENGTH = 16;
/** The filesystem's "no such file" code. */
const NOT_FOUND_ERROR_CODE = "ENOENT";

/** Multipart form field of a local upload ticket: the object key. */
export const LOCAL_UPLOAD_KEY_FIELD = "key";
/** Multipart form field of a local upload ticket: the signed upload token. */
export const LOCAL_UPLOAD_TOKEN_FIELD = "token";
/** Query parameter of a local download URL: the signed download token. */
export const LOCAL_DOWNLOAD_TOKEN_PARAM = "token";

/** The filesystem's "no such file" failure. */
const NotFoundErrorSchema = z.object({ code: z.literal(NOT_FOUND_ERROR_CODE) });

/**
 * Where the product's local transfer endpoints live. The adapter adds the signed token itself.
 *
 * **How to use:** implement it over the product's public address and routes (see the README).
 * **Where to use:** passed once, in {@link LocalObjectStorageOptions}.
 * **Design:** Port (DIP: the kit never knows the product's URL scheme).
 */
export interface LocalStorageRoutes {
	/** Absolute URL of the download endpoint; the adapter appends `?token=…`. */
	downloadEndpoint(): string;
	/** Absolute URL of the upload endpoint for one file (a multipart POST with the key and token fields). */
	uploadEndpoint(fileId: string): string;
	/**
	 * What is stored as a public asset's address: a path the product serves by file id (and rendition), never by raw
	 * object path. A path rather than an absolute URL lets the product add its address when serving, so a saved asset
	 * survives an address change.
	 */
	publicAssetPath(fileId: string, variant: string | undefined): string;
}

/** What {@link LocalObjectStorageAdapter} needs from the product. */
export interface LocalObjectStorageOptions {
	/** The folder holding every container; nothing outside it is ever read or written. */
	readonly root: string;
	/** The one per-process signer, shared with the product's transfer endpoints (which verify). */
	readonly tokens: LocalTransferTokenService;
	readonly routes: LocalStorageRoutes;
	/**
	 * Admits an upload ticket's media type, returning it (or throwing to refuse). The port carries any type; a product
	 * that limits uploads to its document types checks here, before a token is signed. Default: every type.
	 */
	readonly admitUploadMimeType?: (mimeType: string) => string;
}

/**
 * `null` for a missing file; every other filesystem failure propagates.
 *
 * **Design:** narrow error translation (only ENOENT means "absent").
 */
async function nullWhenMissing<T>(operation: () => Promise<T>): Promise<T | null> {
	try {
		return await operation();
	} catch (error) {
		if (NotFoundErrorSchema.safeParse(error).success) {
			return null;
		}
		throw error;
	}
}

/**
 * The identity admission: every media type is admitted.
 *
 * **Design:** Null object for the optional admission rule.
 */
function admitEveryMimeType(mimeType: string): string {
	return mimeType;
}

/**
 * Development object storage on the local disk. Every path is confined to the root (see `resolveLocalObjectPath`)
 * and every upload / download URL carries an expiring, signed capability token ({@link LocalTransferTokenService}) —
 * the local equivalent of a presigned URL.
 *
 * **How to use:** `new LocalObjectStorageAdapter({ root, tokens, routes, admitUploadMimeType })`, bound as the
 * product's `ObjectStorage` and `PublicDelivery` when its storage provider is `local`.
 * **Where to use:** development and tests only — a production deployment should refuse the local provider.
 * **Design:** Adapter (LSP over the storage ports), DIP (routes, tokens and admission rule injected).
 */
export class LocalObjectStorageAdapter implements ObjectStorage, PublicDelivery {
	private readonly _root: string;
	private readonly _tokens: LocalTransferTokenService;
	private readonly _routes: LocalStorageRoutes;
	private readonly _admitUploadMimeType: (mimeType: string) => string;

	/**
	 * Binds the adapter to its root, token signer, routes and upload admission rule.
	 *
	 * **How to use:** see the class.
	 * **Where to use:** the product's storage module.
	 * **Design:** constructor injection of everything product-specific.
	 */
	public constructor(options: LocalObjectStorageOptions) {
		this._root = options.root;
		this._tokens = options.tokens;
		this._routes = options.routes;
		this._admitUploadMimeType = options.admitUploadMimeType ?? admitEveryMimeType;
	}

	/**
	 * Writes the buffer; the revision is derived from the content.
	 *
	 * **How to use:** call it through the `ObjectStorage` port.
	 * **Where to use:** provider-neutral code that reads or writes objects.
	 * **Design:** port method (LSP).
	 */
	public async upload(input: StorageUploadInput): Promise<StorageUploadResult> {
		const absolutePath = this.resolvePath(input.locator);
		await mkdir(dirname(absolutePath), { recursive: true });
		await writeFile(absolutePath, input.buffer);
		const revision = createHash("sha256").update(input.buffer).digest("hex").slice(0, REVISION_HEX_LENGTH);
		return { locator: { ...input.locator, revision }, revision };
	}

	/**
	 * Streams to the file on disk (no parts locally: there is no network to fail).
	 *
	 * **How to use:** call it through the `ObjectStorage` port.
	 * **Where to use:** large objects such as backups.
	 * **Design:** port method (LSP).
	 */
	public async uploadStream(input: StorageStreamUploadInput): Promise<StorageStreamUploadResult> {
		const absolutePath = this.resolvePath(input.locator);
		await mkdir(dirname(absolutePath), { recursive: true });
		await pipeline(input.stream, createWriteStream(absolutePath));
		const stats: Stats = await stat(absolutePath);
		const revision = String(stats.mtimeMs);
		return { locator: { ...input.locator, revision }, revision, sizeBytes: stats.size };
	}

	/**
	 * The object's bytes, or `null` when it does not exist.
	 *
	 * **How to use:** call it through the `ObjectStorage` port.
	 * **Where to use:** provider-neutral code that reads or writes objects.
	 * **Design:** port method (LSP).
	 */
	public async getObject(locator: StorageObjectLocator): Promise<Buffer | null> {
		// `async` on purpose: a refused path is then a rejected promise, like every other provider failure.
		const absolutePath = this.resolvePath(locator);
		const contents: Buffer | null = await nullWhenMissing((): Promise<Buffer> => readFile(absolutePath));
		return contents;
	}

	/**
	 * A read stream over the object, or `null` when it does not exist (or is not a file).
	 *
	 * **How to use:** call it through the `ObjectStorage` port.
	 * **Where to use:** provider-neutral code that reads or writes objects.
	 * **Design:** port method (LSP).
	 */
	public async getObjectStream(locator: StorageObjectLocator): Promise<Readable | null> {
		const absolutePath = this.resolvePath(locator);
		const stats = await nullWhenMissing((): Promise<Stats> => stat(absolutePath));
		if (stats?.isFile() !== true) {
			return null;
		}
		return createReadStream(absolutePath);
	}

	/**
	 * Deletes the object; deleting a missing one is not an error.
	 *
	 * **How to use:** call it through the `ObjectStorage` port.
	 * **Where to use:** provider-neutral code that reads or writes objects.
	 * **Design:** port method (LSP), idempotent.
	 */
	public async deleteObject(locator: StorageObjectLocator): Promise<void> {
		await rm(this.resolvePath(locator), { force: true });
	}

	/**
	 * Copies an object; the copy's revision is derived from its content.
	 *
	 * **How to use:** call it through the `ObjectStorage` port.
	 * **Where to use:** promoting an upload to its final key.
	 * **Design:** port method (LSP).
	 */
	public async copyObject(source: StorageObjectLocator, destination: StorageObjectLocator): Promise<StorageUploadResult> {
		const destinationPath = this.resolvePath(destination);
		await mkdir(dirname(destinationPath), { recursive: true });
		await copyFile(this.resolvePath(source), destinationPath);
		const revision = await this.revisionOf(destinationPath);
		return { locator: { ...destination, revision }, revision };
	}

	/**
	 * A download URL on the product's endpoint carrying a signed token bound to the file, container and key.
	 *
	 * **How to use:** call it through the `ObjectStorage` port.
	 * **Where to use:** provider-neutral code that reads or writes objects.
	 * **Design:** port method (LSP); deferred so an invalid locator surfaces as a rejected promise, like every other
	 * provider error.
	 */
	public getSignedDownloadUrl(input: StorageSignedUrlInput): Promise<string> {
		return Promise.resolve().then((): string => this.signedDownloadUrl(input));
	}

	/**
	 * A multipart upload ticket on the product's endpoint: the key and a signed upload token. Needs
	 * `metadata.fileId` — a local ticket is bound to one file.
	 *
	 * **How to use:** call it through the `ObjectStorage` port.
	 * **Where to use:** provider-neutral code that reads or writes objects.
	 * **Design:** port method (LSP); deferred like {@link getSignedDownloadUrl}.
	 */
	public createBrowserUploadTicket(input: StorageBrowserUploadTicketInput): Promise<StorageBrowserUploadTicketResult> {
		return Promise.resolve().then((): StorageBrowserUploadTicketResult => this.uploadTicket(input));
	}

	/**
	 * Size and SHA-256 of the object, read by streaming it, or `null` when it does not exist.
	 *
	 * **How to use:** call it through the `ObjectStorage` port.
	 * **Where to use:** verifying a browser upload.
	 * **Design:** port method (LSP).
	 */
	public async headObject(locator: StorageObjectLocator): Promise<StorageHeadObjectResult | null> {
		const stream = await this.getObjectStream(locator);
		if (stream === null) {
			return null;
		}
		const digest = await digestStream(stream);
		return {
			sizeBytes: digest.sizeBytes,
			mimeType: null,
			checksumSha256Hex: digest.sha256Hex,
			revision: digest.sha256Hex.slice(0, REVISION_HEX_LENGTH),
		};
	}

	/**
	 * Public assets are served by file id through the product's route (`LocalStorageRoutes.publicAssetPath`), which
	 * looks the file up and serves only live public files — never a raw path.
	 *
	 * **How to use:** call it through the `PublicDelivery` port.
	 * **Where to use:** publishing or withdrawing a public asset.
	 * **Design:** port method (LSP).
	 */
	public publishAsset(input: PublicAssetPublicationInput): Promise<PublicAssetPublicationResult> {
		return Promise.resolve({ publicUrl: this._routes.publicAssetPath(input.fileId, input.variant), revision: input.locator.revision ?? null });
	}

	/**
	 * Nothing to withdraw: the product's public route looks the file up on every request, so a deleted file stops being
	 * served the moment its record changes. No CDN cache to purge.
	 *
	 * **How to use:** call it through the `PublicDelivery` port.
	 * **Where to use:** publishing or withdrawing a public asset.
	 * **Design:** port method (LSP), a no-op by construction.
	 */
	public unpublishAsset(): Promise<PublicAssetWithdrawalResult> {
		return Promise.resolve({ cachedObjectKeys: [] });
	}

	/**
	 * **Design:** checks the locator first, so a token is never signed for a path outside the root.
	 */
	private signedDownloadUrl(input: StorageSignedUrlInput): string {
		this.resolvePath(input.locator);
		const token = this._tokens.signDownload(
			{
				fileId: input.fileId,
				container: input.locator.container,
				path: input.locator.path,
				disposition: input.disposition ?? null,
				fileName: input.fileName ?? null,
			},
			input.expiresInSeconds,
		);
		const query = new URLSearchParams({ [LOCAL_DOWNLOAD_TOKEN_PARAM]: token });
		return `${this._routes.downloadEndpoint()}?${query.toString()}`;
	}

	/**
	 * **Design:** guard clauses (file id, path, admitted media type) before anything is signed.
	 */
	private uploadTicket(input: StorageBrowserUploadTicketInput): StorageBrowserUploadTicketResult {
		const fileId = input.metadata?.fileId;
		if (fileId === undefined) {
			throw new Error("Local upload tickets are bound to a file id (metadata.fileId)");
		}
		this.resolvePath(input.locator);
		const token = this._tokens.signUpload(
			{
				fileId,
				container: input.locator.container,
				path: input.locator.path,
				maxBytes: input.maxBytes,
				mimeType: this._admitUploadMimeType(input.mimeType),
				checksumSha256: input.checksumSha256,
			},
			input.expiresInSeconds,
		);
		return {
			method: "POST_MULTIPART",
			uploadUrl: this._routes.uploadEndpoint(fileId),
			fields: {
				[LOCAL_UPLOAD_KEY_FIELD]: input.locator.path,
				[LOCAL_UPLOAD_TOKEN_FIELD]: token,
			},
		};
	}

	/**
	 * **Design:** the revision of a copy is its content hash, like an upload's.
	 */
	private async revisionOf(absolutePath: string): Promise<string> {
		const digest = await digestStream(createReadStream(absolutePath));
		return digest.sha256Hex.slice(0, REVISION_HEX_LENGTH);
	}

	/**
	 * **Design:** the single choke point every filesystem call passes through (path confinement).
	 */
	private resolvePath(locator: StorageObjectLocator): string {
		return resolveLocalObjectPath(this._root, locator.container, locator.path);
	}
}
