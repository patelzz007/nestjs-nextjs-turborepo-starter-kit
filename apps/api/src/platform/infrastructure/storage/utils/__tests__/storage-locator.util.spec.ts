import { FileCategory, FileStatus, FileVariantKind, FileVisibility, type FileVariant, type StoredFile } from "@prisma/client";
import { describe, expect, it } from "vitest";

import {
	inferStorageProviderFromContainer,
	legacyBucketFieldsFromLocator,
	locatorFromFileVariant,
	locatorFromStoredFile,
	toStorageObjectLocator,
} from "../storage-locator.util";
import { LIVE_ROW_FIELDS } from "../../../persistence/__tests__/base-row-fields";

function storedFile(overrides: Partial<StoredFile>): StoredFile {
	return {
		...LIVE_ROW_FIELDS,
		id: "file-1",
		category: FileCategory.MERCHANT_KYB,
		visibility: FileVisibility.PRIVATE,
		originalName: "a.pdf",
		mimeType: "application/pdf",
		sizeBytes: 1024,
		expectedChecksum: "checksum",
		actualChecksum: null,
		storageProvider: null,
		storageContainer: null,
		objectRevision: null,
		storageBucket: "bucket",
		storagePath: "staging/a.pdf",
		publicPath: null,
		objectGeneration: null,
		imageWidth: null,
		imageHeight: null,
		status: FileStatus.READY,
		scanStatus: null,
		scannedAt: null,
		scanResult: null,
		uploadedById: "user-1",
		productId: null,
		deletedBy: null,
		tenantId: null,
		isDeleted: false,
		deletedAt: null,
		createdAt: 0n,
		updatedAt: 0n,
		...overrides,
	};
}

describe("storage-locator.util", () => {
	it("infers local provider from local-* containers", () => {
		expect(inferStorageProviderFromContainer("local-private-bucket")).toBe("local");
		expect(inferStorageProviderFromContainer("dashboard")).toBe("s3");
	});

	it("builds a neutral locator", () => {
		const locator = toStorageObjectLocator("firebase", "my-bucket", "staging/users/a.pdf", "42");
		expect(locator).toEqual({
			provider: "firebase",
			container: "my-bucket",
			path: "staging/users/a.pdf",
			revision: "42",
		});
	});

	it("maps locator fields to legacy bucket columns", () => {
		const locator = toStorageObjectLocator("s3", "dashboard", "staging/x.png", "gen-1");
		expect(legacyBucketFieldsFromLocator(locator)).toEqual({
			storageBucket: "dashboard",
			objectGeneration: "gen-1",
			storageProvider: "s3",
			storageContainer: "dashboard",
			objectRevision: "gen-1",
		});
	});

	it("reads neutral columns first and rejects cross-provider access", () => {
		const file = storedFile({
			id: "file-1",
			storageProvider: "s3",
			storageContainer: "dashboard",
			storageBucket: "legacy-bucket",
			storagePath: "staging/a.pdf",
			objectRevision: "rev-1",
			objectGeneration: "gen-legacy",
		});

		expect(locatorFromStoredFile(file, "s3")).toEqual({
			provider: "s3",
			container: "dashboard",
			path: "staging/a.pdf",
			revision: "rev-1",
		});

		expect(() => locatorFromStoredFile(file, "firebase")).toThrow(/active provider/);
	});

	it("falls back to legacy bucket/generation when neutral columns are missing", () => {
		const file = storedFile({
			id: "file-2",
			storageProvider: null,
			storageContainer: null,
			storageBucket: "local-private-bucket",
			storagePath: "staging/b.pdf",
			objectRevision: null,
			objectGeneration: "legacy-gen",
		});

		expect(locatorFromStoredFile(file, "local")).toEqual({
			provider: "local",
			container: "local-private-bucket",
			path: "staging/b.pdf",
			revision: "legacy-gen",
		});
	});
});

describe("locatorFromFileVariant", () => {
	function variant(overrides: Partial<FileVariant>): FileVariant {
		return {
			...LIVE_ROW_FIELDS,
			id: "variant-1",
			fileId: "file-1",
			kind: FileVariantKind.THUMBNAIL,
			mimeType: "image/webp",
			sizeBytes: 512,
			storageProvider: null,
			storageContainer: null,
			objectRevision: null,
			storageBucket: "dashboard",
			storagePath: "products/p-1/thumbnail/file-1.webp",
			publicPath: null,
			objectGeneration: null,
			width: 160,
			height: 160,
			createdAt: 0n,
			updatedAt: 0n,
			...overrides,
		};
	}

	it("reads the neutral columns first, like a stored file", () => {
		expect(locatorFromFileVariant(variant({ storageProvider: "s3", storageContainer: "public-origin", objectRevision: "rev-2", objectGeneration: "gen-1" }), "s3")).toEqual({
			provider: "s3",
			container: "public-origin",
			path: "products/p-1/thumbnail/file-1.webp",
			revision: "rev-2",
		});
	});

	it("falls back to the legacy bucket and generation, then to no revision", () => {
		expect(locatorFromFileVariant(variant({ objectGeneration: "gen-1" }), "s3")).toMatchObject({ container: "dashboard", revision: "gen-1" });
		expect(locatorFromFileVariant(variant({ storageBucket: "local-public-bucket" }), "local")).toMatchObject({ provider: "local", revision: null });
	});

	it("refuses a rendition stored on another provider than the active one", () => {
		expect(() => locatorFromFileVariant(variant({}), "firebase")).toThrow('Variant variant-1 is stored on provider "s3" but active provider is "firebase"');
	});
});
