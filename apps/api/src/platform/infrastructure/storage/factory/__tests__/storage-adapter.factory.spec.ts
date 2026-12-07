import { FirebaseObjectStorageAdapter, STORAGE_APP_NAME } from "@kit/storage/firebase";
import { S3ObjectStorageAdapter } from "@kit/storage/s3";
import { deleteApp, getApps } from "firebase-admin/app";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createTestTypedConfig } from "../../../../../../e2e/support/test-api-env";
import { LocalObjectStorageAdapter, LocalTransferTokenService } from "@kit/storage/local";
import { createStorageAdapter, firebaseStorageOptions, s3PublicDeliverySettings } from "../storage-adapter.factory";

const FIREBASE_BUCKET = "app.appspot.com";

const S3_ENV = {
	STORAGE_PROVIDER: "s3",
	STORAGE_PRIVATE_CONTAINER: "app-test-private",
	STORAGE_PUBLIC_CONTAINER: "app-test-public-origin",
	STORAGE_CLOUDFRONT_PUBLIC_DOMAIN: "d111111abcdef8.cloudfront.net",
	STORAGE_CLOUDFRONT_DISTRIBUTION_ID: "E2QWRUHAPOMQZL",
};

describe("createStorageAdapter", () => {
	afterEach((): void => {
		vi.unstubAllEnvs();
	});

	it("builds the S3 adapter with no AWS access keys configured (credentials come from the IAM role chain)", () => {
		vi.stubEnv("AWS_ACCESS_KEY_ID", undefined);
		vi.stubEnv("AWS_SECRET_ACCESS_KEY", undefined);

		expect(createStorageAdapter(createTestTypedConfig(S3_ENV), new LocalTransferTokenService())).toBeInstanceOf(S3ObjectStorageAdapter);
	});

	it("builds the local adapter for STORAGE_PROVIDER=local", () => {
		expect(createStorageAdapter(createTestTypedConfig({ STORAGE_PROVIDER: "local" }), new LocalTransferTokenService())).toBeInstanceOf(LocalObjectStorageAdapter);
	});

	it("builds the Firebase adapter for STORAGE_PROVIDER=firebase, on the storage's own app", async () => {
		const config = createTestTypedConfig({ STORAGE_PROVIDER: "firebase", FIREBASE_STORAGE_BUCKET: FIREBASE_BUCKET, FIREBASE_PROJECT_ID: "rewardhub-test" });

		expect(createStorageAdapter(config, new LocalTransferTokenService())).toBeInstanceOf(FirebaseObjectStorageAdapter);
		await Promise.all(
			getApps()
				.filter((app) => app.name === STORAGE_APP_NAME)
				.map((app) => deleteApp(app)),
		);
	});
});

describe("firebaseStorageOptions", () => {
	it("names FIREBASE_STORAGE_BUCKET, else the private container", () => {
		expect(
			firebaseStorageOptions(createTestTypedConfig({ STORAGE_PROVIDER: "firebase", FIREBASE_STORAGE_BUCKET: FIREBASE_BUCKET, FIREBASE_PROJECT_ID: "rewardhub-test" })),
		).toStrictEqual({
			projectId: "rewardhub-test",
			bucketName: FIREBASE_BUCKET,
		});
		expect(
			firebaseStorageOptions(createTestTypedConfig({ STORAGE_PROVIDER: "firebase", STORAGE_PRIVATE_CONTAINER: "app-private", FIREBASE_PROJECT_ID: "rewardhub-test" }))
				.bucketName,
		).toBe("app-private");
	});

	it("refuses a configuration without a Firebase project", () => {
		expect(() => firebaseStorageOptions(createTestTypedConfig({ STORAGE_PROVIDER: "firebase", FIREBASE_STORAGE_BUCKET: FIREBASE_BUCKET }))).toThrow(
			"FIREBASE_PROJECT_ID is required when STORAGE_PROVIDER=firebase",
		);
	});
});

describe("s3PublicDeliverySettings", () => {
	it("delivers public assets from the public-origin bucket through the CloudFront host", () => {
		expect(s3PublicDeliverySettings(createTestTypedConfig(S3_ENV))).toEqual({ publicContainer: "app-test-public-origin", cdnHost: "d111111abcdef8.cloudfront.net" });
	});

	it("refuses a configuration without a CloudFront host", () => {
		expect(() => s3PublicDeliverySettings(createTestTypedConfig({ STORAGE_PROVIDER: "local" }))).toThrow(/STORAGE_CLOUDFRONT_PUBLIC_DOMAIN/);
	});
});
