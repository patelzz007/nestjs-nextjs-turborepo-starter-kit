// ============================================
// platform/infrastructure/storage/factory/storage-adapter.factory.ts — picks the storage driver for STORAGE_PROVIDER
// ============================================
// Every driver is a `@kit/storage` adapter implementing the same two ports, so the rest of the API never knows which
// one runs (Liskov substitution). This file holds only the API's choice and the config each driver needs.
//
// Design: Factory (one switch over the provider — OCP: a new provider is one more case), DIP (callers get the ports).

import type { ObjectStorage, PublicDelivery } from "@kit/storage";
import { createFirebaseObjectStorageAdapter, type FirebaseObjectStorageOptions } from "@kit/storage/firebase";
import { LocalObjectStorageAdapter, type LocalTransferTokenService } from "@kit/storage/local";
import { createS3Client, S3ObjectStorageAdapter, type S3PublicDeliverySettings } from "@kit/storage/s3";

import type { TypedConfigService } from "../../../../config/typed-config.service";
import { localObjectStorageOptions } from "./local-storage-binding";

/** What every driver gives the API: private objects and public delivery. */
export type StorageAdapter = ObjectStorage & PublicDelivery;

/**
 * The S3 public-delivery settings `checkStorageRules` guarantees whenever STORAGE_PROVIDER=s3.
 *
 * **How to use:** `new S3ObjectStorageAdapter(client, s3PublicDeliverySettings(config))`.
 * **Where to use:** {@link createStorageAdapter}.
 * **Design:** Mapper (config → the kit's settings), fails loudly if the boot-time rule was bypassed.
 */
export function s3PublicDeliverySettings(config: TypedConfigService): S3PublicDeliverySettings {
	const cdnHost: string | null = config.storage.cloudfrontPublicDomain;
	if (cdnHost === null) {
		throw new Error("STORAGE_CLOUDFRONT_PUBLIC_DOMAIN is required when STORAGE_PROVIDER=s3 (checkStorageRules enforces this)");
	}
	return { publicContainer: config.storage.publicContainer, cdnHost };
}

/**
 * The Firebase project and bucket for STORAGE_PROVIDER=firebase: `FIREBASE_STORAGE_BUCKET`, else the private container.
 *
 * **How to use:** `createFirebaseObjectStorageAdapter(firebaseStorageOptions(config))`.
 * **Where to use:** {@link createStorageAdapter}.
 * **Design:** Mapper (config → the kit's options).
 */
export function firebaseStorageOptions(config: Pick<TypedConfigService, "storage">): FirebaseObjectStorageOptions {
	const projectId = config.storage.firebaseProjectId;
	if (projectId === null) {
		throw new Error("FIREBASE_PROJECT_ID is required when STORAGE_PROVIDER=firebase");
	}
	return { projectId, bucketName: config.storage.firebaseStorageBucket ?? config.storage.privateContainer };
}

/**
 * The configured storage driver.
 *
 * **How to use:** `createStorageAdapter(config, localTokens)` — `localTokens` is the process's one
 * `LocalTransferTokenService` (used only by the local driver, shared with the local transfer endpoints).
 * **Where to use:** `StorageModule` and the stored-file seed.
 * **Design:** Factory (exhaustive switch — a new provider fails to compile until handled).
 */
export function createStorageAdapter(config: TypedConfigService, localTokens: LocalTransferTokenService): StorageAdapter {
	switch (config.storage.provider) {
		case "s3":
			return new S3ObjectStorageAdapter(createS3Client({ region: config.storage.awsRegion }), s3PublicDeliverySettings(config));
		case "firebase":
			return createFirebaseObjectStorageAdapter(firebaseStorageOptions(config));
		case "local":
			return new LocalObjectStorageAdapter(localObjectStorageOptions(config, localTokens));
	}
}
