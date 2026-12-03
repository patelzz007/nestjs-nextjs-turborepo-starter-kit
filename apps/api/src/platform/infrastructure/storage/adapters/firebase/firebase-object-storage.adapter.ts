import { randomUUID } from "node:crypto";
import type { Readable, Writable } from "node:stream";
import { pipeline } from "node:stream/promises";

import type { StorageObjectLocator } from "@workspace/shared";
import { applicationDefault, getApps, initializeApp, type App } from "firebase-admin/app";
import { getStorage } from "firebase-admin/storage";
import { z } from "zod";

import type { TypedConfigService } from "../../../../../config/typed-config.service";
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
} from "../../domain/object-storage.port";
import type {
	PublicAssetPublicationInput,
	PublicAssetPublicationResult,
	PublicAssetWithdrawalInput,
	PublicAssetWithdrawalResult,
	PublicDelivery,
} from "../../domain/public-delivery.port";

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

/** The files of `app`'s Cloud Storage. */
export function firebaseFileOf(app: App): NativeGcsFileOf {
	return (locator: StorageObjectLocator): NativeGcsFile => getStorage(app).bucket(locator.container).file(locator.path);
}

/** The Firebase bucket objects live in: `FIREBASE_STORAGE_BUCKET`, else the private container. */
function firebaseBucketName(config: Pick<TypedConfigService, "storage">): string {
	return config.storage.firebaseStorageBucket ?? config.storage.privateContainer;
}

/**
 * The adapter for STORAGE_PROVIDER=firebase, on the storage's own Firebase app (created here, with the application
 * default credentials, the first time; never another part's app, which has its own credential and project).
 */
export function createFirebaseObjectStorageAdapter(config: Pick<TypedConfigService, "storage">): FirebaseObjectStorageAdapter {
	const projectId = config.storage.firebaseProjectId;
	if (projectId === null) {
		throw new Error("FIREBASE_PROJECT_ID is required when STORAGE_PROVIDER=firebase");
	}
	const bucketName = firebaseBucketName(config);
	const app: App =
		getApps().find((candidate: App): boolean => candidate.name === STORAGE_APP_NAME) ??
		initializeApp({ projectId, storageBucket: bucketName, credential: applicationDefault() }, STORAGE_APP_NAME);
	return new FirebaseObjectStorageAdapter(bucketName, firebaseFileOf(app));
}

export class FirebaseObjectStorageAdapter implements ObjectStorage, PublicDelivery {
	public constructor(
		/** The bucket public download URLs name. */
		public readonly bucketName: string,
		private readonly fileOf: NativeGcsFileOf,
	) {}

	public async upload(input: StorageUploadInput): Promise<StorageUploadResult> {
		const file = this.fileOf(input.locator);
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

	/** A resumable upload: Cloud Storage sends it in chunks and resumes from the last one acknowledged. */
	public async uploadStream(input: StorageStreamUploadInput): Promise<StorageStreamUploadResult> {
		const file = this.fileOf(input.locator);
		await pipeline(input.stream, file.createWriteStream({ resumable: true, contentType: input.contentType, metadata: { metadata: input.metadata ?? {} } }));
		const [metadata] = await file.getMetadata();
		const revision = revisionFromMetadata(metadata);
		return { locator: { ...input.locator, revision }, revision, sizeBytes: Number(metadata.size ?? 0) };
	}

	public async getObject(locator: StorageObjectLocator): Promise<Buffer | null> {
		try {
			const [buffer] = await this.fileOf(locator).download();
			return buffer;
		} catch (error) {
			if (MissingObjectErrorSchema.safeParse(error).success) {
				return null;
			}
			throw error;
		}
	}

	public async getObjectStream(locator: StorageObjectLocator): Promise<Readable | null> {
		const file = this.fileOf(locator);
		const [exists] = await file.exists();
		if (!exists) {
			return null;
		}
		return file.createReadStream();
	}

	public async deleteObject(locator: StorageObjectLocator): Promise<void> {
		await this.fileOf(locator).delete({ ignoreNotFound: true });
	}

	public async copyObject(source: StorageObjectLocator, destination: StorageObjectLocator): Promise<StorageUploadResult> {
		await this.fileOf(source).copy(`gs://${destination.container}/${destination.path}`);
		const [metadata] = await this.fileOf(destination).getMetadata();
		const revision = revisionFromMetadata(metadata);
		return { locator: { ...destination, revision }, revision };
	}

	public async getSignedDownloadUrl(input: StorageSignedUrlInput): Promise<string> {
		const [url] = await this.fileOf(input.locator).getSignedUrl({
			action: "read",
			expires: Date.now() + input.expiresInSeconds * MS_PER_SECOND,
			...(input.disposition !== undefined && input.fileName !== undefined
				? { responseDisposition: `${input.disposition}; filename="${input.fileName.replaceAll('"', "_")}"` }
				: {}),
		});
		return url;
	}

	public async createBrowserUploadTicket(input: StorageBrowserUploadTicketInput): Promise<StorageBrowserUploadTicketResult> {
		const [url] = await this.fileOf(input.locator).getSignedUrl({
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

	public async headObject(locator: StorageObjectLocator): Promise<StorageHeadObjectResult | null> {
		try {
			const [metadata] = await this.fileOf(locator).getMetadata();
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

	public async publishAsset(input: PublicAssetPublicationInput): Promise<PublicAssetPublicationResult> {
		const downloadToken = randomUUID();
		const file = this.fileOf(input.locator);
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

	/** Revokes the download token, so the published Firebase URL stops working at once (no CDN cache to purge). */
	public async unpublishAsset(input: PublicAssetWithdrawalInput): Promise<PublicAssetWithdrawalResult> {
		try {
			await this.fileOf(input.locator).setMetadata({ metadata: { [FIREBASE_DOWNLOAD_TOKENS_KEY]: null } });
		} catch (error) {
			if (!MissingObjectErrorSchema.safeParse(error).success) {
				throw error;
			}
		}
		return { cachedObjectKeys: [] };
	}
}

function revisionFromMetadata(metadata: GcsObjectMetadata): string | null {
	return metadata.generation !== undefined ? String(metadata.generation) : null;
}
