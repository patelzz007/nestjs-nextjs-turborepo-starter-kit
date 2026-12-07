import { randomUUID } from "node:crypto";
import type { Readable, Writable } from "node:stream";
import { pipeline } from "node:stream/promises";

import { applicationDefault, getApps, initializeApp, type App } from "firebase-admin/app";
import { getStorage } from "firebase-admin/storage";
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
import type {
	PublicAssetPublicationInput,
	PublicAssetPublicationResult,
	PublicAssetWithdrawalInput,
	PublicAssetWithdrawalResult,
	PublicDelivery,
} from "../ports/public-delivery.port";

interface GcsObjectMetadata {
	readonly size?: string | number;
	readonly contentType?: string;
	readonly generation?: string | number;
}

/** How an object is written: its type and its custom metadata. */
interface GcsWriteOptions {
	readonly contentType: string;
	readonly metadata: { readonly metadata: Record<string, string> };
}

/**
 * The calls this adapter makes on a `@google-cloud/storage` file (as Firebase Admin hands it out), in their
 * promise form only: the native class also overloads each with a callback form this adapter never uses.
 */
export interface NativeGcsFile {
	save(data: Buffer, options: GcsWriteOptions): Promise<void>;
	/** The metadata, then the raw API response. */
	getMetadata(): Promise<[GcsObjectMetadata, object]>;
	download(): Promise<[Buffer]>;
	exists(): Promise<[boolean]>;
	createReadStream(): Readable;
	createWriteStream(options: GcsWriteOptions & { readonly resumable: boolean }): Writable;
	delete(options: { readonly ignoreNotFound: boolean }): Promise<object>;
	/** `destination` is a `gs://bucket/path` URL, so a copy may cross buckets. */
	copy(destination: string): Promise<object>;
	getSignedUrl(config: {
		readonly action: "read" | "write";
		readonly expires: number;
		readonly contentType?: string;
		readonly responseDisposition?: string;
		readonly extensionHeaders?: Record<string, string>;
	}): Promise<[string]>;
	/** A `null` custom-metadata value removes that key. */
	setMetadata(metadata: { readonly metadata?: Record<string, string | null>; readonly contentType?: string; readonly contentDisposition?: string }): Promise<object>;
}

const HTTP_NOT_FOUND = 404;
const MS_PER_SECOND = 1_000;
/** Custom metadata key whose token makes an object readable through the Firebase download URL. */
const FIREBASE_DOWNLOAD_TOKENS_KEY = "firebaseStorageDownloadTokens";

/** Google Cloud Storage reports a missing object as an ApiError with HTTP code 404. */
const MissingObjectErrorSchema = z.object({ code: z.literal(HTTP_NOT_FOUND) });

/** Opens the native file a locator names (no request is made until a method is called on it). */
export type NativeGcsFileOf = (locator: StorageObjectLocator) => NativeGcsFile;

/** The storage's own named Firebase app, so it never runs on another part's app (the push sender's `notifications-fcm`). */
export const STORAGE_APP_NAME = "platform-storage";

/**
 * The files of `app`'s Cloud Storage.
 *
 * **How to use:** `new FirebaseObjectStorageAdapter(bucketName, firebaseFileOf(app))`.
 * **Where to use:** {@link createFirebaseObjectStorageAdapter}; tests pass their own file opener instead.
 * **Design:** factory of the `NativeGcsFileOf` seam (the SDK stays behind one function).
 */
export function firebaseFileOf(app: App): NativeGcsFileOf {
	return (locator: StorageObjectLocator): NativeGcsFile => getStorage(app).bucket(locator.container).file(locator.path);
}

/** Where the Firebase storage lives. */
export interface FirebaseObjectStorageOptions {
	readonly projectId: string;
	/** The bucket objects live in, also named in public download URLs. */
	readonly bucketName: string;
}

/**
 * The Firebase adapter, on the storage's own Firebase app (created here, with the application default credentials,
 * the first time; never another part's app, which has its own credential and project).
 *
 * **How to use:** `createFirebaseObjectStorageAdapter({ projectId, bucketName })`.
 * **Where to use:** the product's storage module when `STORAGE_PROVIDER=firebase`.
 * **Design:** factory function (reuses the named app: idempotent across module reloads).
 */
export function createFirebaseObjectStorageAdapter({ projectId, bucketName }: FirebaseObjectStorageOptions): FirebaseObjectStorageAdapter {
	const app: App =
		getApps().find((candidate: App): boolean => candidate.name === STORAGE_APP_NAME) ??
		initializeApp({ projectId, storageBucket: bucketName, credential: applicationDefault() }, STORAGE_APP_NAME);
	return new FirebaseObjectStorageAdapter(bucketName, firebaseFileOf(app));
}

/**
 * Firebase (Google Cloud Storage) object storage. Public assets are served through Firebase download-token URLs,
 * so withdrawing one revokes its token at once (no CDN cache to purge).
 *
 * **How to use:** `createFirebaseObjectStorageAdapter({ projectId, bucketName })`, bound to both ports.
 * **Where to use:** the product's storage module when `STORAGE_PROVIDER=firebase`.
 * **Design:** Adapter implementing the `ObjectStorage` and `PublicDelivery` ports (Liskov: interchangeable with
 * the S3 and local adapters); the SDK reached only through `NativeGcsFileOf` (testable seam).
 */
export class FirebaseObjectStorageAdapter implements ObjectStorage, PublicDelivery {
	/** The bucket public download URLs name. */
	public readonly bucketName: string;
	private readonly _fileOf: NativeGcsFileOf;

	/**
	 * Binds the adapter to a bucket name and a file opener.
	 *
	 * **How to use:** see the class (tests pass a fake `fileOf`).
	 * **Where to use:** {@link createFirebaseObjectStorageAdapter} and tests.
	 * **Design:** constructor injection.
	 */
	public constructor(bucketName: string, fileOf: NativeGcsFileOf) {
		this.bucketName = bucketName;
		this._fileOf = fileOf;
	}

	/**
	 * Writes a buffered object and answers its generation as the revision.
	 *
	 * **How to use:** call it through the `ObjectStorage` port.
	 * **Where to use:** server-side uploads of small objects.
	 * **Design:** port implementation.
	 */
	public async upload(input: StorageUploadInput): Promise<StorageUploadResult> {
		const file = this._fileOf(input.locator);
		await file.save(input.buffer, {
			contentType: input.mimeType,
			metadata: {
				metadata: input.metadata ?? {},
			},
		});
		const [metadata] = await file.getMetadata();
		const revision = revisionFromMetadata(metadata);
		return { locator: { ...input.locator, revision }, revision };
	}

	/**
	 * A resumable upload: Cloud Storage sends it in chunks and resumes from the last one acknowledged.
	 *
	 * **How to use:** call it through the `ObjectStorage` port.
	 * **Where to use:** large private objects (database backups).
	 * **Design:** port implementation (constant memory).
	 */
	public async uploadStream(input: StorageStreamUploadInput): Promise<StorageStreamUploadResult> {
		const file = this._fileOf(input.locator);
		await pipeline(input.stream, file.createWriteStream({ resumable: true, contentType: input.contentType, metadata: { metadata: input.metadata ?? {} } }));
		const [metadata] = await file.getMetadata();
		const revision = revisionFromMetadata(metadata);
		return { locator: { ...input.locator, revision }, revision, sizeBytes: Number(metadata.size ?? 0) };
	}

	/**
	 * The whole object in memory; null when it does not exist.
	 *
	 * **How to use:** call it through the `ObjectStorage` port.
	 * **Where to use:** small objects only.
	 * **Design:** port implementation (404 → null).
	 */
	public async getObject(locator: StorageObjectLocator): Promise<Buffer | null> {
		try {
			const [buffer] = await this._fileOf(locator).download();
			return buffer;
		} catch (error) {
			if (MissingObjectErrorSchema.safeParse(error).success) {
				return null;
			}
			throw error;
		}
	}

	/**
	 * The object's bytes as a stream; null when it does not exist.
	 *
	 * **How to use:** call it through the `ObjectStorage` port.
	 * **Where to use:** downloads, scans and digests.
	 * **Design:** port implementation.
	 */
	public async getObjectStream(locator: StorageObjectLocator): Promise<Readable | null> {
		const file = this._fileOf(locator);
		const [exists] = await file.exists();
		if (!exists) {
			return null;
		}
		return file.createReadStream();
	}

	/**
	 * Deletes the object; a missing one is not an error.
	 *
	 * **How to use:** call it through the `ObjectStorage` port.
	 * **Where to use:** cleanup of staged or erased objects.
	 * **Design:** port implementation (idempotent).
	 */
	public async deleteObject(locator: StorageObjectLocator): Promise<void> {
		await this._fileOf(locator).delete({ ignoreNotFound: true });
	}

	/**
	 * Server-side copy, answering the destination's generation.
	 *
	 * **How to use:** call it through the `ObjectStorage` port.
	 * **Where to use:** promoting a staged upload to its final key.
	 * **Design:** port implementation.
	 */
	public async copyObject(source: StorageObjectLocator, destination: StorageObjectLocator): Promise<StorageUploadResult> {
		await this._fileOf(source).copy(`gs://${destination.container}/${destination.path}`);
		const [metadata] = await this._fileOf(destination).getMetadata();
		const revision = revisionFromMetadata(metadata);
		return { locator: { ...destination, revision }, revision };
	}

	/**
	 * A V4 signed read URL, with an optional `Content-Disposition` (quotes neutralised).
	 *
	 * **How to use:** call it through the `ObjectStorage` port.
	 * **Where to use:** authorised download endpoints.
	 * **Design:** port implementation (short-lived capability URL).
	 */
	public async getSignedDownloadUrl(input: StorageSignedUrlInput): Promise<string> {
		const [url] = await this._fileOf(input.locator).getSignedUrl({
			action: "read",
			expires: Date.now() + input.expiresInSeconds * MS_PER_SECOND,
			...(input.disposition !== undefined && input.fileName !== undefined
				? { responseDisposition: `${input.disposition}; filename="${input.fileName.replaceAll('"', "_")}"` }
				: {}),
		});
		return url;
	}

	/**
	 * A signed PUT URL pinning the content type and the file's metadata headers.
	 *
	 * **How to use:** call it through the `ObjectStorage` port.
	 * **Where to use:** the "start upload" endpoint; the browser uploads straight to Cloud Storage.
	 * **Design:** port implementation.
	 */
	public async createBrowserUploadTicket(input: StorageBrowserUploadTicketInput): Promise<StorageBrowserUploadTicketResult> {
		const [url] = await this._fileOf(input.locator).getSignedUrl({
			action: "write",
			expires: Date.now() + input.expiresInSeconds * MS_PER_SECOND,
			contentType: input.mimeType,
			extensionHeaders: {
				"x-goog-meta-file-id": input.metadata?.fileId ?? "",
				"x-goog-meta-category": input.metadata?.category ?? "",
				"x-goog-meta-uploaded-by-id": input.metadata?.uploadedById ?? "",
			},
		});
		return {
			method: "PUT",
			uploadUrl: url,
			headers: {
				"Content-Type": input.mimeType,
			},
		};
	}

	/**
	 * The object's size, type and generation (no SHA-256: Cloud Storage keeps MD5/CRC32C); null when missing.
	 *
	 * **How to use:** call it through the `ObjectStorage` port.
	 * **Where to use:** confirming a browser upload landed.
	 * **Design:** port implementation (404 → null).
	 */
	public async headObject(locator: StorageObjectLocator): Promise<StorageHeadObjectResult | null> {
		try {
			const [metadata] = await this._fileOf(locator).getMetadata();
			return {
				sizeBytes: Number(metadata.size ?? 0),
				mimeType: metadata.contentType ?? null,
				checksumSha256Hex: null,
				revision: revisionFromMetadata(metadata),
			};
		} catch (error) {
			if (MissingObjectErrorSchema.safeParse(error).success) {
				return null;
			}
			throw error;
		}
	}

	/**
	 * Gives the object a fresh download token and answers its Firebase download URL.
	 *
	 * **How to use:** call it through the `PublicDelivery` port.
	 * **Where to use:** promoting a public asset to READY.
	 * **Design:** port implementation (a new token per publication: old links never come back).
	 */
	public async publishAsset(input: PublicAssetPublicationInput): Promise<PublicAssetPublicationResult> {
		const downloadToken = randomUUID();
		const file = this._fileOf(input.locator);
		await file.setMetadata({
			metadata: {
				[FIREBASE_DOWNLOAD_TOKENS_KEY]: downloadToken,
			},
			contentType: input.mimeType,
			contentDisposition: `inline; filename="${input.fileName.replaceAll('"', "_")}"`,
		});
		const encodedPath = encodeURIComponent(input.locator.path);
		return {
			publicUrl: `https://firebasestorage.googleapis.com/v0/b/${this.bucketName}/o/${encodedPath}?alt=media&token=${downloadToken}`,
			revision: input.locator.revision ?? null,
		};
	}

	/**
	 * Revokes the download token, so the published Firebase URL stops working at once (no CDN cache to purge).
	 *
	 * **How to use:** call it through the `PublicDelivery` port.
	 * **Where to use:** deleting a public asset, or undoing a failed READY transition.
	 * **Design:** port implementation (idempotent: a missing object is already withdrawn).
	 */
	public async unpublishAsset(input: PublicAssetWithdrawalInput): Promise<PublicAssetWithdrawalResult> {
		try {
			await this._fileOf(input.locator).setMetadata({ metadata: { [FIREBASE_DOWNLOAD_TOKENS_KEY]: null } });
		} catch (error) {
			if (!MissingObjectErrorSchema.safeParse(error).success) {
				throw error;
			}
		}
		return { cachedObjectKeys: [] };
	}
}

/**
 * The object's generation as its revision; null when the metadata has none.
 *
 * **Design:** private pure helper.
 */
function revisionFromMetadata(metadata: GcsObjectMetadata): string | null {
	return metadata.generation !== undefined ? String(metadata.generation) : null;
}
