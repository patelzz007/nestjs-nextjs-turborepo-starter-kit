# `@kit/storage`

Object storage behind provider-neutral ports. Feature code talks to the ports and never imports a cloud SDK. Each provider lives in its own entry, so a product installs only the SDK it uses. The package also holds the stream, checksum, file-name and ZIP helpers that every provider and the file features share. Which file types a product accepts, how it names object paths and how it wires providers at boot stay in the product.

| | |
|---|---|
| **Runtime** | Node (`./contracts`: anywhere) |
| **Licence** | MIT. `"private": true` until the first publish (decision P4) |
| **Forbidden consumers** | Browser and mobile bundles may import `./contracts` only (listed in `SERVER_ONLY_KIT_PACKAGES`) |

## Public exports

| Entry | What it gives | Needs |
|---|---|---|
| `@kit/storage` | `ObjectStorage`, `PublicDelivery`, `CdnCacheInvalidator`, `MalwareScanner`, `ImageProcessor` ports; `NoCdnCacheInvalidator`, `NoMalwareScanner`; `digestStream`, `readStreamPrefix`, `readStreamFully`, `streamChunkToBuffer`, `sha256HexToBase64`/`sha256Base64ToHex`, `sanitizeFileName`, `sanitizePostgresText`, `zipArchiveStream`; `PUBLIC_ASSET_CACHE_CONTROL` | `fflate` (bundled) |
| `@kit/storage/contracts` | `StorageProviderSchema`, `StorageObjectLocatorSchema` | `zod` |
| `@kit/storage/s3` | `S3ObjectStorageAdapter` (multipart upload, presigned POST, CloudFront public origin), `createS3Client`, `CloudFrontCacheInvalidator`, `createCloudFrontClient` | the AWS SDK v3 clients, `@smithy/node-http-handler` |
| `@kit/storage/firebase` | `FirebaseObjectStorageAdapter`, `createFirebaseObjectStorageAdapter({ projectId, bucketName })` | `firebase-admin` |
| `@kit/storage/sharp` | `SharpImageProcessor` | `sharp` |
| `@kit/storage/local` | `LocalObjectStorageAdapter` (development storage on the local disk), the `LocalStorageRoutes` port, `LocalTransferTokenService` (signed, expiring upload / download tokens — the local presigned URL), `resolveLocalObjectPath` / `assertStrictlyInsideRoot` (path-traversal guard), the form-field and query-parameter names | Node only |

Every SDK is an optional peer dependency: install the ones your entries need.

## Binding it

```ts
function createStorageAdapter(config: StorageConfig): ObjectStorage & PublicDelivery {
	switch (config.provider) {
		case "s3":
			return new S3ObjectStorageAdapter(createS3Client({ region: config.region }), { publicContainer: config.publicBucket, cdnHost: config.cdnHost });
		case "firebase":
			return createFirebaseObjectStorageAdapter({ projectId: config.firebaseProject, bucketName: config.bucket });
		case "local":
			return new LocalObjectStorageAdapter({ root: config.localRoot, tokens: localTokens, routes: localRoutes, admitUploadMimeType });
	}
}
```

### The local driver

For development without a cloud account. Every path is confined to `root` (two independent checks), and every URL carries a token signed with a per-process key, so a restart invalidates outstanding links. Build ONE `LocalTransferTokenService` per process and share it between the adapter (signs) and your transfer endpoints (verify). Your product answers three questions through `LocalStorageRoutes`:

| Method | Answer |
|---|---|
| `downloadEndpoint()` | absolute URL of your download endpoint (the adapter appends `?token=…`; read it back with `LOCAL_DOWNLOAD_TOKEN_PARAM`) |
| `uploadEndpoint(fileId)` | absolute URL of your multipart upload endpoint (form fields `LOCAL_UPLOAD_KEY_FIELD`, `LOCAL_UPLOAD_TOKEN_FIELD`) |
| `publicAssetPath(fileId, variant)` | the path you serve a public asset at, by file id — never a raw object path |

`admitUploadMimeType` (optional) refuses an upload ticket's media type before a token is signed. Refuse the local provider in production.

Media types are plain strings in the ports. Check a file's type against your allowlist and its bytes before it reaches storage. S3 credentials are never passed: the AWS SDK's default chain (an IAM role in deployment, an SSO profile locally) signs every request.

## Options

All passed in by the caller (regions, buckets, CDN host, Firebase project). The package never reads `process.env`.

## Required models

None. A product records where each object lives as a `StorageObjectLocator` in its own tables.

## Tests

Unit tests in `__tests__/`, 100% on all four coverage metrics (R11). The S3 and CloudFront adapters run through a recording transport, so the real SDK serializes and signs every request and only the network hop is replaced. Database and HTTP end-to-end tests stay in the application that uses the package.
