import { Readable } from "node:stream";

import {
	AbortMultipartUploadCommand,
	CompleteMultipartUploadCommand,
	CopyObjectCommand,
	CreateMultipartUploadCommand,
	UploadPartCommand,
	DeleteObjectCommand,
	GetObjectCommand,
	HeadObjectCommand,
	PutObjectCommand,
	type CompletedPart,
	type S3Client,
	S3ServiceException,
	type GetObjectCommandOutput,
} from "@aws-sdk/client-s3";
import { createPresignedPost } from "@aws-sdk/s3-presigned-post";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { CaughtValueSchema, caughtValueError } from "@kit/core/contracts";
import { z } from "zod";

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
import {
	PUBLIC_ASSET_CACHE_CONTROL,
	type PublicAssetPublicationInput,
	type PublicAssetPublicationResult,
	type PublicAssetWithdrawalInput,
	type PublicAssetWithdrawalResult,
	type PublicDelivery,
} from "../ports/public-delivery.port";
import { sha256Base64ToHex, sha256HexToBase64 } from "../utils/checksum.util";
import { StreamChunkSchema, streamChunkToBuffer } from "../utils/object-stream.util";
import type { StorageObjectLocator } from "../contracts";

const HTTP_NOT_FOUND = 404;
/** Multipart part size: S3's minimum is 5 MiB for every part but the last. */
export const MULTIPART_PART_BYTES = 16 * 1_024 * 1_024;
/** Attempts per part before the whole upload is aborted. */
export const MULTIPART_PART_ATTEMPTS = 3;
/** Server-side encryption applied to every object the API writes (SSE-S3). */
const SERVER_SIDE_ENCRYPTION = "AES256";

/** S3 reports a missing key as a 404 service exception (NoSuchKey on GET, NotFound on HEAD). */
const MissingObjectErrorSchema = z.instanceof(S3ServiceException).refine((error: S3ServiceException): boolean => error.$metadata.httpStatusCode === HTTP_NOT_FOUND);

/** In Node.js the SDK returns an object's body as a Readable. */
const NodeBodySchema = z.instanceof(Readable, { error: "S3 GetObject did not return a Node.js stream" });

/**
 * URL-encodes each key segment, keeping the `/` separators (copy sources and public URLs).
 *
 * **How to use:** `` `https://${cdnHost}/${encodeObjectKey(key)}` ``.
 * **Where to use:** wherever an object key becomes part of a URL or a copy source.
 * **Design:** pure encoder.
 */
export function encodeObjectKey(path: string): string {
	return path
		.split("/")
		.map((segment: string): string => encodeURIComponent(segment))
		.join("/");
}

/**
 * `x-amz-copy-source` value: `<bucket>/<url-encoded key>` (S3 rejects or misreads unencoded keys with spaces, `+`, `%` …).
 *
 * **Design:** private pure helper.
 */
function copySourceOf(locator: StorageObjectLocator): string {
	return `${locator.container}/${encodeObjectKey(locator.path)}`;
}

/**
 * The ETag without its quotes, as the object's revision; null when S3 sent none.
 *
 * **Design:** private pure helper.
 */
function revisionFromEtag(etag: string | undefined): string | null {
	return etag !== undefined ? etag.replaceAll('"', "") : null;
}

/** Where public assets are delivered from: the CloudFront origin bucket and the CDN host in front of it. */
export interface S3PublicDeliverySettings {
	/** Bucket CloudFront reads through Origin Access Control (block-all public access). */
	readonly publicContainer: string;
	/** Bare host name of the CloudFront distribution (or its custom domain). */
	readonly cdnHost: string;
}

/**
 * AWS S3 object storage.
 *
 * Every upload lands in the private container. A READY public asset is then
 * published by copying its final object into the public-origin bucket under
 * the same key, and is served from `https://<cdnHost>/<key>`; withdrawing it
 * deletes that copy. The client is built by {@link createS3Client} and signs
 * with whatever the AWS SDK default credential chain resolves (an IAM role in
 * deployments) — this class never sees a credential.
 *
 * **How to use:** `new S3ObjectStorageAdapter(createS3Client({ region }), { publicContainer, cdnHost })`, bound to both ports.
 * **Where to use:** the product's storage module when `STORAGE_PROVIDER=s3`.
 * **Design:** Adapter implementing the `ObjectStorage` and `PublicDelivery` ports (Liskov: interchangeable with
 * the local and Firebase adapters); SSE on every write; missing objects are `null`, every other failure throws.
 */
export class S3ObjectStorageAdapter implements ObjectStorage, PublicDelivery {
	private readonly _client: S3Client;
	private readonly _delivery: S3PublicDeliverySettings;

	/**
	 * Binds the adapter to a client and the public delivery settings.
	 *
	 * **How to use:** see the class.
	 * **Where to use:** the composition root.
	 * **Design:** constructor injection.
	 */
	public constructor(client: S3Client, delivery: S3PublicDeliverySettings) {
		this._client = client;
		this._delivery = delivery;
	}

	/**
	 * Writes a buffered object (server-side encrypted) and answers its revision.
	 *
	 * **How to use:** `await storage.upload({ locator, buffer, mimeType, metadata })` through the port.
	 * **Where to use:** server-side uploads of small objects (renditions, generated files).
	 * **Design:** port implementation.
	 */
	public async upload(input: StorageUploadInput): Promise<StorageUploadResult> {
		const result = await this._client.send(
			new PutObjectCommand({
				Bucket: input.locator.container,
				Key: input.locator.path,
				Body: input.buffer,
				ContentType: input.mimeType,
				ServerSideEncryption: SERVER_SIDE_ENCRYPTION,
				Metadata: input.metadata ?? {},
			}),
		);
		const revision = revisionFromEtag(result.ETag);
		return { locator: { ...input.locator, revision }, revision };
	}

	/**
	 * Multipart upload: the stream is cut into {@link MULTIPART_PART_BYTES} parts, each sent (and, on
	 * failure, retried up to {@link MULTIPART_PART_ATTEMPTS} times) on its own, so a network blip
	 * re-sends one part, never the whole object. Any part that still fails aborts the upload, so no
	 * half-written object or orphaned parts are left behind.
	 *
	 * **How to use:** `await storage.uploadStream({ locator, stream, contentType })` through the port.
	 * **Where to use:** large private objects (database backups).
	 * **Design:** port implementation (constant memory; all-or-nothing through abort).
	 */
	public async uploadStream(input: StorageStreamUploadInput): Promise<StorageStreamUploadResult> {
		const { locator } = input;
		const created = await this._client.send(
			new CreateMultipartUploadCommand({
				Bucket: locator.container,
				Key: locator.path,
				ContentType: input.contentType,
				ServerSideEncryption: SERVER_SIDE_ENCRYPTION,
				Metadata: input.metadata ?? {},
			}),
		);
		const uploadId: string | undefined = created.UploadId;
		if (uploadId === undefined) {
			throw new Error("S3 did not start the multipart upload");
		}
		try {
			const parts: CompletedPart[] = [];
			let sizeBytes = 0;
			for await (const part of chunked(input.stream, MULTIPART_PART_BYTES)) {
				const partNumber: number = parts.length + 1;
				const etag: string = await this.uploadPartWithRetry(locator, uploadId, partNumber, part);
				parts.push({ ETag: etag, PartNumber: partNumber });
				sizeBytes += part.length;
			}
			const done = await this._client.send(
				new CompleteMultipartUploadCommand({ Bucket: locator.container, Key: locator.path, UploadId: uploadId, MultipartUpload: { Parts: parts } }),
			);
			const revision = revisionFromEtag(done.ETag);
			return { locator: { ...locator, revision }, revision, sizeBytes };
		} catch (error) {
			await this._client.send(new AbortMultipartUploadCommand({ Bucket: locator.container, Key: locator.path, UploadId: uploadId })).catch(() => undefined);
			throw error;
		}
	}

	/**
	 * Sends one part, retrying it up to {@link MULTIPART_PART_ATTEMPTS} times; answers its ETag.
	 *
	 * **Design:** private bounded retry (only the failed part is re-sent).
	 */
	private async uploadPartWithRetry(locator: StorageObjectLocator, uploadId: string, partNumber: number, body: Buffer): Promise<string> {
		let lastError: Error = new Error(`Part ${String(partNumber)} was not uploaded`);
		for (let attempt = 1; attempt <= MULTIPART_PART_ATTEMPTS; attempt += 1) {
			try {
				const result = await this._client.send(
					new UploadPartCommand({ Bucket: locator.container, Key: locator.path, UploadId: uploadId, PartNumber: partNumber, Body: body }),
				);
				if (result.ETag !== undefined) {
					return result.ETag;
				}
				lastError = new Error(`S3 returned no ETag for part ${String(partNumber)}`);
			} catch (error) {
				lastError = caughtValueError(CaughtValueSchema.safeParse(error).data);
			}
		}
		throw lastError;
	}

	/**
	 * The whole object in memory; null when it does not exist.
	 *
	 * **How to use:** `const bytes = await storage.getObject(locator)` through the port.
	 * **Where to use:** small objects only (prefer {@link getObjectStream}).
	 * **Design:** port implementation.
	 */
	public async getObject(locator: StorageObjectLocator): Promise<Buffer | null> {
		const result = await this.sendGetObject(locator);
		if (result?.Body === undefined) {
			return null;
		}
		const bytes = await result.Body.transformToByteArray();
		return Buffer.from(bytes);
	}

	/**
	 * The object's bytes as a Node stream; null when it does not exist.
	 *
	 * **How to use:** `(await storage.getObjectStream(locator))?.pipe(response)` through the port.
	 * **Where to use:** downloads, scans and digests of objects of any size.
	 * **Design:** port implementation (zod-checked SDK body, no cast).
	 */
	public async getObjectStream(locator: StorageObjectLocator): Promise<Readable | null> {
		const result = await this.sendGetObject(locator);
		if (result?.Body === undefined) {
			return null;
		}
		return NodeBodySchema.parse(result.Body);
	}

	/**
	 * Deletes the object (idempotent: a missing object is not an error on S3).
	 *
	 * **How to use:** `await storage.deleteObject(locator)` through the port.
	 * **Where to use:** cleanup of staged or erased objects.
	 * **Design:** port implementation.
	 */
	public async deleteObject(locator: StorageObjectLocator): Promise<void> {
		await this._client.send(
			new DeleteObjectCommand({
				Bucket: locator.container,
				Key: locator.path,
			}),
		);
	}

	/**
	 * Server-side copy (metadata kept, encrypted), answering the destination's revision.
	 *
	 * **How to use:** `await storage.copyObject(stagedLocator, finalLocator)` through the port.
	 * **Where to use:** promoting a staged upload to its final key.
	 * **Design:** port implementation (no bytes pass through the API).
	 */
	public async copyObject(source: StorageObjectLocator, destination: StorageObjectLocator): Promise<StorageUploadResult> {
		const result = await this._client.send(
			new CopyObjectCommand({
				Bucket: destination.container,
				Key: destination.path,
				CopySource: copySourceOf(source),
				ServerSideEncryption: SERVER_SIDE_ENCRYPTION,
				MetadataDirective: "COPY",
			}),
		);
		const revision = revisionFromEtag(result.CopyObjectResult?.ETag);
		return { locator: { ...destination, revision }, revision };
	}

	/**
	 * A presigned GET URL, with an optional `Content-Disposition` (quotes in the name neutralised).
	 *
	 * **How to use:** `await storage.getSignedDownloadUrl({ locator, fileId, expiresInSeconds: 60, disposition: "attachment", fileName })`.
	 * **Where to use:** authorised download endpoints (the client fetches S3 directly).
	 * **Design:** port implementation (short-lived capability URL).
	 */
	public getSignedDownloadUrl(input: StorageSignedUrlInput): Promise<string> {
		const responseContentDisposition =
			input.disposition !== undefined && input.fileName !== undefined ? `${input.disposition}; filename="${input.fileName.replaceAll('"', "_")}"` : undefined;
		const command = new GetObjectCommand({
			Bucket: input.locator.container,
			Key: input.locator.path,
			ResponseContentDisposition: responseContentDisposition,
		});
		return getSignedUrl(this._client, command, { expiresIn: input.expiresInSeconds });
	}

	/**
	 * A presigned POST policy pinning size range, content type, SHA-256 checksum and encryption.
	 *
	 * **How to use:** `const ticket = await storage.createBrowserUploadTicket({ locator, mimeType, maxBytes, checksumSha256, expiresInSeconds })`.
	 * **Where to use:** the "start upload" endpoint; the browser uploads straight to S3.
	 * **Design:** port implementation (S3 itself enforces every declared fact).
	 */
	public async createBrowserUploadTicket(input: StorageBrowserUploadTicketInput): Promise<StorageBrowserUploadTicketResult> {
		const checksumBase64 = sha256HexToBase64(input.checksumSha256);
		const result = await createPresignedPost(this._client, {
			Bucket: input.locator.container,
			Key: input.locator.path,
			Conditions: [
				["content-length-range", 1, input.maxBytes],
				["eq", "$Content-Type", input.mimeType],
				["eq", "$x-amz-checksum-algorithm", "SHA256"],
				["eq", "$x-amz-checksum-sha256", checksumBase64],
				["eq", "$x-amz-server-side-encryption", SERVER_SIDE_ENCRYPTION],
			],
			Fields: {
				"Content-Type": input.mimeType,
				"x-amz-checksum-algorithm": "SHA256",
				"x-amz-checksum-sha256": checksumBase64,
				"x-amz-server-side-encryption": SERVER_SIDE_ENCRYPTION,
				"x-amz-meta-file-id": input.metadata?.fileId ?? "",
				"x-amz-meta-category": input.metadata?.category ?? "",
				"x-amz-meta-uploaded-by-id": input.metadata?.uploadedById ?? "",
			},
			Expires: input.expiresInSeconds,
		});
		return { method: "POST_MULTIPART", uploadUrl: result.url, fields: result.fields };
	}

	/**
	 * The object's size, type, SHA-256 and revision; null when it does not exist.
	 *
	 * **How to use:** `const head = await storage.headObject(locator)` through the port.
	 * **Where to use:** confirming a browser upload landed as declared.
	 * **Design:** port implementation (404 → null, every other failure thrown).
	 */
	public async headObject(locator: StorageObjectLocator): Promise<StorageHeadObjectResult | null> {
		try {
			const result = await this._client.send(
				new HeadObjectCommand({
					Bucket: locator.container,
					Key: locator.path,
					ChecksumMode: "ENABLED",
				}),
			);
			return {
				sizeBytes: result.ContentLength ?? 0,
				mimeType: result.ContentType ?? null,
				checksumSha256Hex: result.ChecksumSHA256 !== undefined ? sha256Base64ToHex(result.ChecksumSHA256) : null,
				revision: revisionFromEtag(result.ETag),
			};
		} catch (error) {
			if (MissingObjectErrorSchema.safeParse(error).success) {
				return null;
			}
			throw error;
		}
	}

	/**
	 * The GetObject response; null when the object does not exist.
	 *
	 * **Design:** private helper shared by both read methods (DRY).
	 */
	private async sendGetObject(locator: StorageObjectLocator): Promise<GetObjectCommandOutput | null> {
		try {
			return await this._client.send(new GetObjectCommand({ Bucket: locator.container, Key: locator.path }));
		} catch (error) {
			if (MissingObjectErrorSchema.safeParse(error).success) {
				return null;
			}
			throw error;
		}
	}

	/**
	 * Copies the promoted private object into the CloudFront origin bucket
	 * (same key) with the asset's content type and cache policy, and returns its
	 * CDN URL. Re-publishing overwrites the copy, so a retried promotion is safe.
	 *
	 * **How to use:** `const { publicUrl } = await delivery.publishAsset({ locator, fileId, mimeType, fileName })`.
	 * **Where to use:** promoting a public asset to READY.
	 * **Design:** port implementation (idempotent overwrite).
	 */
	public async publishAsset(input: PublicAssetPublicationInput): Promise<PublicAssetPublicationResult> {
		const result = await this._client.send(
			new CopyObjectCommand({
				Bucket: this._delivery.publicContainer,
				Key: input.locator.path,
				CopySource: copySourceOf(input.locator),
				MetadataDirective: "REPLACE",
				ContentType: input.mimeType,
				ContentDisposition: "inline",
				CacheControl: PUBLIC_ASSET_CACHE_CONTROL,
				Metadata: { "file-id": input.fileId },
				ServerSideEncryption: SERVER_SIDE_ENCRYPTION,
			}),
		);
		return {
			publicUrl: `https://${this._delivery.cdnHost}/${encodeObjectKey(input.locator.path)}`,
			revision: revisionFromEtag(result.CopyObjectResult?.ETag),
		};
	}

	/**
	 * Deletes the public-origin copy (S3 deletes are idempotent) and reports its
	 * key, which CloudFront may still hold at the edge, for invalidation.
	 *
	 * **How to use:** `const { cachedObjectKeys } = await delivery.unpublishAsset({ locator, fileId })`, then queue a CDN purge.
	 * **Where to use:** deleting a public asset, or undoing a failed READY transition.
	 * **Design:** port implementation (idempotent; the purge is left to a retried job).
	 */
	public async unpublishAsset(input: PublicAssetWithdrawalInput): Promise<PublicAssetWithdrawalResult> {
		await this._client.send(
			new DeleteObjectCommand({
				Bucket: this._delivery.publicContainer,
				Key: input.locator.path,
			}),
		);
		return { cachedObjectKeys: [input.locator.path] };
	}
}

/**
 * Cuts a byte stream into buffers of `size` bytes (the last one shorter).
 *
 * **How to use:** `for await (const part of chunked(stream, MULTIPART_PART_BYTES)) …`.
 * **Where to use:** multipart uploads.
 * **Design:** async generator (constant memory: at most one part plus one chunk buffered).
 */
export async function* chunked(stream: Readable, size: number): AsyncGenerator<Buffer> {
	let pending: Buffer[] = [];
	let pendingBytes = 0;
	for await (const chunk of stream) {
		const bytes: Buffer = streamChunkToBuffer(StreamChunkSchema.parse(chunk));
		pending.push(bytes);
		pendingBytes += bytes.length;
		while (pendingBytes >= size) {
			const joined: Buffer = Buffer.concat(pending);
			yield joined.subarray(0, size);
			const rest: Buffer = joined.subarray(size);
			pending = rest.length === 0 ? [] : [rest];
			pendingBytes = rest.length;
		}
	}
	if (pendingBytes > 0) {
		yield Buffer.concat(pending);
	}
}
