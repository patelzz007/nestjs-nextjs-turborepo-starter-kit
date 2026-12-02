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
import { CaughtValueSchema, caughtValueError, type StorageObjectLocator } from "@workspace/shared";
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
} from "../../domain/object-storage.port";
import {
	PUBLIC_ASSET_CACHE_CONTROL,
	type PublicAssetPublicationInput,
	type PublicAssetPublicationResult,
	type PublicAssetWithdrawalInput,
	type PublicAssetWithdrawalResult,
	type PublicDelivery,
} from "../../domain/public-delivery.port";
import { sha256Base64ToHex, sha256HexToBase64 } from "../../utils/checksum.util";
import { StreamChunkSchema, streamChunkToBuffer } from "../../utils/object-stream.util";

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

/** URL-encodes each key segment, keeping the `/` separators (copy sources and public URLs). */
export function encodeObjectKey(path: string): string {
	return path
		.split("/")
		.map((segment: string): string => encodeURIComponent(segment))
		.join("/");
}

/** `x-amz-copy-source` value: `<bucket>/<url-encoded key>` (S3 rejects or misreads unencoded keys with spaces, `+`, `%` …). */
function copySourceOf(locator: StorageObjectLocator): string {
	return `${locator.container}/${encodeObjectKey(locator.path)}`;
}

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
 */
export class S3ObjectStorageAdapter implements ObjectStorage, PublicDelivery {
	public constructor(
		private readonly client: S3Client,
		private readonly delivery: S3PublicDeliverySettings,
	) {}

	public async upload(input: StorageUploadInput): Promise<StorageUploadResult> {
		const result = await this.client.send(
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
	 */
	public async uploadStream(input: StorageStreamUploadInput): Promise<StorageStreamUploadResult> {
		const { locator } = input;
		const created = await this.client.send(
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
			const done = await this.client.send(
				new CompleteMultipartUploadCommand({ Bucket: locator.container, Key: locator.path, UploadId: uploadId, MultipartUpload: { Parts: parts } }),
			);
			const revision = revisionFromEtag(done.ETag);
			return { locator: { ...locator, revision }, revision, sizeBytes };
		} catch (error) {
			await this.client.send(new AbortMultipartUploadCommand({ Bucket: locator.container, Key: locator.path, UploadId: uploadId })).catch(() => undefined);
			throw error;
		}
	}

	private async uploadPartWithRetry(locator: StorageObjectLocator, uploadId: string, partNumber: number, body: Buffer): Promise<string> {
		let lastError: Error = new Error(`Part ${String(partNumber)} was not uploaded`);
		for (let attempt = 1; attempt <= MULTIPART_PART_ATTEMPTS; attempt += 1) {
			try {
				const result = await this.client.send(new UploadPartCommand({ Bucket: locator.container, Key: locator.path, UploadId: uploadId, PartNumber: partNumber, Body: body }));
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

	public async getObject(locator: StorageObjectLocator): Promise<Buffer | null> {
		const result = await this.sendGetObject(locator);
		if (result?.Body === undefined) {
			return null;
		}
		const bytes = await result.Body.transformToByteArray();
		return Buffer.from(bytes);
	}

	public async getObjectStream(locator: StorageObjectLocator): Promise<Readable | null> {
		const result = await this.sendGetObject(locator);
		if (result?.Body === undefined) {
			return null;
		}
		return NodeBodySchema.parse(result.Body);
	}

	public async deleteObject(locator: StorageObjectLocator): Promise<void> {
		await this.client.send(
			new DeleteObjectCommand({
				Bucket: locator.container,
				Key: locator.path,
			}),
		);
	}

	public async copyObject(source: StorageObjectLocator, destination: StorageObjectLocator): Promise<StorageUploadResult> {
		const result = await this.client.send(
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

	public async getSignedDownloadUrl(input: StorageSignedUrlInput): Promise<string> {
		const responseContentDisposition =
			input.disposition !== undefined && input.fileName !== undefined ? `${input.disposition}; filename="${input.fileName.replaceAll('"', "_")}"` : undefined;
		const command = new GetObjectCommand({
			Bucket: input.locator.container,
			Key: input.locator.path,
			ResponseContentDisposition: responseContentDisposition,
		});
		return getSignedUrl(this.client, command, { expiresIn: input.expiresInSeconds });
	}

	public async createBrowserUploadTicket(input: StorageBrowserUploadTicketInput): Promise<StorageBrowserUploadTicketResult> {
		const checksumBase64 = sha256HexToBase64(input.checksumSha256);
		const result = await createPresignedPost(this.client, {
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

	public async headObject(locator: StorageObjectLocator): Promise<StorageHeadObjectResult | null> {
		try {
			const result = await this.client.send(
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

	private async sendGetObject(locator: StorageObjectLocator): Promise<GetObjectCommandOutput | null> {
		try {
			return await this.client.send(new GetObjectCommand({ Bucket: locator.container, Key: locator.path }));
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
	 */
	public async publishAsset(input: PublicAssetPublicationInput): Promise<PublicAssetPublicationResult> {
		const result = await this.client.send(
			new CopyObjectCommand({
				Bucket: this.delivery.publicContainer,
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
			publicUrl: `https://${this.delivery.cdnHost}/${encodeObjectKey(input.locator.path)}`,
			revision: revisionFromEtag(result.CopyObjectResult?.ETag),
		};
	}

	/**
	 * Deletes the public-origin copy (S3 deletes are idempotent) and reports its
	 * key, which CloudFront may still hold at the edge, for invalidation.
	 */
	public async unpublishAsset(input: PublicAssetWithdrawalInput): Promise<PublicAssetWithdrawalResult> {
		await this.client.send(
			new DeleteObjectCommand({
				Bucket: this.delivery.publicContainer,
				Key: input.locator.path,
			}),
		);
		return { cachedObjectKeys: [input.locator.path] };
	}
}

/** Cuts a byte stream into buffers of `size` bytes (the last one shorter). */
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
