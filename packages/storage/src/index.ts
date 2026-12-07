// Object storage: the provider-neutral ports (private objects, public delivery, CDN invalidation, malware scanning,
// image processing), the no-op CDN and scanner, and the stream, checksum, file-name and ZIP helpers. Providers live
// in their own entries (`./s3`, `./firebase`, `./sharp`) so a product pulls in only the SDK it uses.
export { StorageObjectLocatorSchema, StorageProviderSchema, type StorageObjectLocator, type StorageProvider } from "./contracts";
export { NoCdnCacheInvalidator } from "./null/no-cdn-cache-invalidator";
export { NoMalwareScanner } from "./null/no-malware-scanner.adapter";
export type { CdnCacheInvalidator, CdnInvalidationRequest } from "./ports/cdn-cache.port";
export { ImageProcessor, UnreadableImageError, type ImageDimensions, type RenderedImage } from "./ports/image-processor.port";
export { MalwareScannerUnavailableError, type MalwareScanner, type MalwareScanResult, type MalwareScanSubject } from "./ports/malware-scanner.port";
export type {
	ObjectStorage,
	StorageBrowserUploadTicketInput,
	StorageBrowserUploadTicketResult,
	StorageHeadObjectResult,
	StorageSignedUrlInput,
	StorageStreamUploadInput,
	StorageStreamUploadResult,
	StorageUploadInput,
	StorageUploadResult,
} from "./ports/object-storage.port";
export {
	PUBLIC_ASSET_CACHE_CONTROL,
	type PublicAssetPublicationInput,
	type PublicAssetPublicationResult,
	type PublicAssetWithdrawalInput,
	type PublicAssetWithdrawalResult,
	type PublicDelivery,
} from "./ports/public-delivery.port";
export { sha256Base64ToHex, sha256HexToBase64 } from "./utils/checksum.util";
export { digestStream, readStreamFully, readStreamPrefix, StreamChunkSchema, streamChunkToBuffer, StreamTooLargeError, type StreamChunk } from "./utils/object-stream.util";
export { sanitizeFileName } from "./utils/sanitize-file-name.util";
export { sanitizePostgresText } from "./utils/sanitize-postgres-text.util";
export { zipArchiveEntryName, zipArchiveStream, type ZipArchiveEntry } from "./utils/zip-archive.util";
