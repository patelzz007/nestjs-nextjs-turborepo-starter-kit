import { PassThrough, Readable, type Writable } from "node:stream";

import type { StorageObjectLocator } from "@workspace/shared";
import { applicationDefault, deleteApp, getApp, getApps, initializeApp, type App } from "firebase-admin/app";
import { afterEach, describe, expect, it, vi, type Mock } from "vitest";

import { createTestTypedConfig } from "../../../../../../../e2e/support/test-api-env";
import type { StorageBrowserUploadTicketInput } from "../../../domain/object-storage.port";
import { createStorageAdapter } from "../../../factory/storage-adapter.factory";
import { LocalTransferTokenService } from "../../local/local-transfer-token.service";
import {
	createFirebaseObjectStorageAdapter,
	FirebaseObjectStorageAdapter,
	firebaseFileOf,
	STORAGE_APP_NAME,
	type NativeGcsFile,
	type NativeGcsFileOf,
} from "../firebase-object-storage.adapter";

const BUCKET = "app.appspot.com";
const LOCATOR: StorageObjectLocator = { provider: "firebase", container: BUCKET, path: "users/u-1/avatar/a b.png", revision: null };
const DESTINATION: StorageObjectLocator = { provider: "firebase", container: BUCKET, path: "users/u-1/avatar/copy.png", revision: null };
const HTTP_NOT_FOUND = 404;
const LINK_TTL_SECONDS = 60;

/** A Cloud Storage file whose every call the test scripts. */
interface ScriptedGcsFile extends NativeGcsFile {
	readonly save: Mock<NativeGcsFile["save"]>;
	readonly getMetadata: Mock<NativeGcsFile["getMetadata"]>;
	readonly download: Mock<NativeGcsFile["download"]>;
	readonly exists: Mock<NativeGcsFile["exists"]>;
	readonly createReadStream: Mock<NativeGcsFile["createReadStream"]>;
	readonly createWriteStream: Mock<NativeGcsFile["createWriteStream"]>;
	readonly delete: Mock<NativeGcsFile["delete"]>;
	readonly copy: Mock<NativeGcsFile["copy"]>;
	readonly getSignedUrl: Mock<NativeGcsFile["getSignedUrl"]>;
	readonly setMetadata: Mock<NativeGcsFile["setMetadata"]>;
}

function scriptedFile(): ScriptedGcsFile {
	return {
		save: vi.fn<NativeGcsFile["save"]>(),
		getMetadata: vi.fn<NativeGcsFile["getMetadata"]>(),
		download: vi.fn<NativeGcsFile["download"]>(),
		exists: vi.fn<NativeGcsFile["exists"]>(),
		createReadStream: vi.fn<NativeGcsFile["createReadStream"]>(),
		createWriteStream: vi.fn<NativeGcsFile["createWriteStream"]>(),
		delete: vi.fn<NativeGcsFile["delete"]>(),
		copy: vi.fn<NativeGcsFile["copy"]>(),
		getSignedUrl: vi.fn<NativeGcsFile["getSignedUrl"]>(),
		setMetadata: vi.fn<NativeGcsFile["setMetadata"]>(),
	};
}

/** One scripted file per path, so a test can script the very object the adapter calls. */
function filesOf(): { readonly fileOf: NativeGcsFileOf; readonly file: (locator: StorageObjectLocator) => ScriptedGcsFile } {
	const files = new Map<string, ScriptedGcsFile>();
	const file = (locator: StorageObjectLocator): ScriptedGcsFile => {
		const known = files.get(locator.path) ?? scriptedFile();
		files.set(locator.path, known);
		return known;
	};
	return { fileOf: file, file };
}

function notFound(): Error {
	return Object.assign(new Error("No such object"), { code: HTTP_NOT_FOUND });
}

/** The names of the Firebase apps this process holds (firebase-admin keeps one registry per process). */
function appNames(): string[] {
	return getApps().map((app: App): string => app.name);
}

/** The apps that existed before this file's tests: another spec's, never deleted here. */
const appsBefore = new Set(appNames());

// Every app a test here creates is deleted after it, so a spec sharing the worker's modules (the `shared` project)
// never finds one left behind.
afterEach(async () => {
	await Promise.all(
		getApps()
			.filter((app: App): boolean => !appsBefore.has(app.name))
			.map(async (app: App): Promise<void> => deleteApp(app)),
	);
});

describe("createFirebaseObjectStorageAdapter", () => {
	it("refuses a configuration without a Firebase project", () => {
		expect(() => createFirebaseObjectStorageAdapter(createTestTypedConfig({ STORAGE_PROVIDER: "firebase", FIREBASE_STORAGE_BUCKET: BUCKET }))).toThrow(
			"FIREBASE_PROJECT_ID is required when STORAGE_PROVIDER=firebase",
		);
	});

	it("creates the storage's own Firebase app on first use and reuses it after, through the storage factory too", () => {
		const config = createTestTypedConfig({ STORAGE_PROVIDER: "firebase", FIREBASE_STORAGE_BUCKET: BUCKET, FIREBASE_PROJECT_ID: "rewardhub-test" });
		expect(appNames()).not.toContain(STORAGE_APP_NAME);

		expect(createFirebaseObjectStorageAdapter(config)).toBeInstanceOf(FirebaseObjectStorageAdapter);
		expect(createStorageAdapter(config, new LocalTransferTokenService())).toBeInstanceOf(FirebaseObjectStorageAdapter);
		expect(appNames().filter((name: string): boolean => name === STORAGE_APP_NAME)).toHaveLength(1);
	});

	// Regression (2026-12-03): the adapter took whichever app came first, so after the push sender had created its
	// `notifications-fcm` app, Cloud Storage ran on that app and its service account.
	it("never borrows another part of the process's Firebase app", () => {
		const config = createTestTypedConfig({ STORAGE_PROVIDER: "firebase", FIREBASE_STORAGE_BUCKET: BUCKET, FIREBASE_PROJECT_ID: "rewardhub-test" });
		initializeApp({ projectId: "push-project", credential: applicationDefault() }, "notifications-fcm");

		createFirebaseObjectStorageAdapter(config);

		expect(appNames()).toContain(STORAGE_APP_NAME);
		expect(getApp(STORAGE_APP_NAME).options).toMatchObject({ projectId: "rewardhub-test", storageBucket: BUCKET });
	});

	it("names the Firebase bucket in public URLs, else the private container", () => {
		const firebaseBucket = createFirebaseObjectStorageAdapter(
			createTestTypedConfig({ STORAGE_PROVIDER: "firebase", FIREBASE_STORAGE_BUCKET: BUCKET, FIREBASE_PROJECT_ID: "rewardhub-test" }),
		);
		const privateContainer = createFirebaseObjectStorageAdapter(
			createTestTypedConfig({ STORAGE_PROVIDER: "firebase", STORAGE_PRIVATE_CONTAINER: "app-private", FIREBASE_PROJECT_ID: "rewardhub-test" }),
		);

		expect(firebaseBucket.bucketName).toBe(BUCKET);
		expect(privateContainer.bucketName).toBe("app-private");
	});
});

describe("firebaseFileOf", () => {
	it("opens the Cloud Storage file a locator names, without making a request", () => {
		// Cloud Storage takes only a certificate or the application default credential; neither is used (no call is made).
		const app = initializeApp({ projectId: "firebase-adapter-spec", storageBucket: BUCKET, credential: applicationDefault() }, "firebase-adapter-spec");

		const file = firebaseFileOf(app)(LOCATOR);

		expect(file).toHaveProperty("name", LOCATOR.path);
		expect(file).toHaveProperty("bucket.name", BUCKET);
	});
});

describe("FirebaseObjectStorageAdapter", () => {
	it("uploads a buffer with its metadata and answers the object's generation as its revision", async () => {
		const { fileOf, file } = filesOf();
		file(LOCATOR).save.mockResolvedValue();
		file(LOCATOR).getMetadata.mockResolvedValue([{ generation: 7 }, {}]);
		const adapter = new FirebaseObjectStorageAdapter(BUCKET, fileOf);

		await expect(adapter.upload({ locator: LOCATOR, buffer: Buffer.from("png"), mimeType: "image/png", metadata: { fileId: "f-1" } })).resolves.toStrictEqual({
			locator: { ...LOCATOR, revision: "7" },
			revision: "7",
		});
		await adapter.upload({ locator: LOCATOR, buffer: Buffer.from("png"), mimeType: "image/png" });

		expect(file(LOCATOR).save.mock.calls.map(([, options]) => options)).toStrictEqual([
			{ contentType: "image/png", metadata: { metadata: { fileId: "f-1" } } },
			{ contentType: "image/png", metadata: { metadata: {} } },
		]);
	});

	it("streams an upload resumably and reads its size back, an unknown size and generation as zero and none", async () => {
		const { fileOf, file } = filesOf();
		const received: string[] = [];
		file(LOCATOR).createWriteStream.mockImplementation((): Writable => {
			const sink = new PassThrough();
			sink.on("data", (chunk: Buffer): void => void received.push(chunk.toString()));
			return sink;
		});
		file(LOCATOR)
			.getMetadata.mockResolvedValueOnce([{ size: "5", generation: "8" }, {}])
			.mockResolvedValueOnce([{}, {}]);
		const adapter = new FirebaseObjectStorageAdapter(BUCKET, fileOf);

		const first = await adapter.uploadStream({ locator: LOCATOR, stream: Readable.from(["dump", "!"]), contentType: "application/gzip", metadata: { kind: "backup" } });
		const second = await adapter.uploadStream({ locator: LOCATOR, stream: Readable.from([]), contentType: "application/gzip" });

		expect(first).toStrictEqual({ locator: { ...LOCATOR, revision: "8" }, revision: "8", sizeBytes: 5 });
		expect(second).toStrictEqual({ locator: { ...LOCATOR, revision: null }, revision: null, sizeBytes: 0 });
		expect(received.join("")).toBe("dump!");
		expect(file(LOCATOR).createWriteStream.mock.calls.map(([options]) => options)).toStrictEqual([
			{ resumable: true, contentType: "application/gzip", metadata: { metadata: { kind: "backup" } } },
			{ resumable: true, contentType: "application/gzip", metadata: { metadata: {} } },
		]);
	});

	it("reads an object, answers null for a missing one, and passes on any other failure", async () => {
		const { fileOf, file } = filesOf();
		file(LOCATOR)
			.download.mockResolvedValueOnce([Buffer.from("bytes")])
			.mockRejectedValueOnce(notFound())
			.mockRejectedValueOnce(new Error("quota exceeded"));
		const adapter = new FirebaseObjectStorageAdapter(BUCKET, fileOf);

		await expect(adapter.getObject(LOCATOR)).resolves.toStrictEqual(Buffer.from("bytes"));
		await expect(adapter.getObject(LOCATOR)).resolves.toBeNull();
		await expect(adapter.getObject(LOCATOR)).rejects.toThrow("quota exceeded");
	});

	it("streams an object that exists, answers null for one that does not, and deletes without minding a missing one", async () => {
		const { fileOf, file } = filesOf();
		const stream = Readable.from(["bytes"]);
		file(LOCATOR).exists.mockResolvedValueOnce([true]).mockResolvedValueOnce([false]);
		file(LOCATOR).createReadStream.mockReturnValue(stream);
		file(LOCATOR).delete.mockResolvedValue([{}]);
		const adapter = new FirebaseObjectStorageAdapter(BUCKET, fileOf);

		await expect(adapter.getObjectStream(LOCATOR)).resolves.toBe(stream);
		await expect(adapter.getObjectStream(LOCATOR)).resolves.toBeNull();
		await adapter.deleteObject(LOCATOR);

		expect(file(LOCATOR).delete.mock.calls).toStrictEqual([[{ ignoreNotFound: true }]]);
	});

	it("copies an object to its destination and answers the copy's generation", async () => {
		const { fileOf, file } = filesOf();
		file(LOCATOR).copy.mockResolvedValue([{}, {}]);
		file(DESTINATION).getMetadata.mockResolvedValue([{ generation: "9" }, {}]);

		await expect(new FirebaseObjectStorageAdapter(BUCKET, fileOf).copyObject(LOCATOR, DESTINATION)).resolves.toStrictEqual({
			locator: { ...DESTINATION, revision: "9" },
			revision: "9",
		});
		expect(file(LOCATOR).copy.mock.calls).toStrictEqual([["gs://app.appspot.com/users/u-1/avatar/copy.png"]]);
	});

	it("signs a download URL, naming the file in its disposition only when both are given", async () => {
		const { fileOf, file } = filesOf();
		file(LOCATOR).getSignedUrl.mockResolvedValue(["https://signed.example/read"]);
		const adapter = new FirebaseObjectStorageAdapter(BUCKET, fileOf);

		await expect(
			adapter.getSignedDownloadUrl({ locator: LOCATOR, fileId: "f-1", expiresInSeconds: LINK_TTL_SECONDS, disposition: "attachment", fileName: 'menu "v2".pdf' }),
		).resolves.toBe("https://signed.example/read");
		await adapter.getSignedDownloadUrl({ locator: LOCATOR, fileId: "f-1", expiresInSeconds: LINK_TTL_SECONDS, disposition: "inline" });

		const [first, second] = file(LOCATOR).getSignedUrl.mock.calls.map(([config]) => config);
		expect(first).toMatchObject({ action: "read", responseDisposition: 'attachment; filename="menu _v2_.pdf"' });
		expect(second).not.toHaveProperty("responseDisposition");
	});

	it("issues a browser upload ticket bound to the type and the file's metadata, empty headers when there is none", async () => {
		const { fileOf, file } = filesOf();
		file(LOCATOR).getSignedUrl.mockResolvedValue(["https://signed.example/write"]);
		const adapter = new FirebaseObjectStorageAdapter(BUCKET, fileOf);
		const ticket: StorageBrowserUploadTicketInput = {
			locator: LOCATOR,
			mimeType: "image/png",
			maxBytes: 1_000,
			checksumSha256: "a".repeat(64),
			expiresInSeconds: LINK_TTL_SECONDS,
		};

		await expect(adapter.createBrowserUploadTicket({ ...ticket, metadata: { fileId: "f-1", category: "USER_AVATAR", uploadedById: "u-1" } })).resolves.toStrictEqual({
			method: "PUT",
			uploadUrl: "https://signed.example/write",
			headers: { "Content-Type": "image/png" },
		});
		await adapter.createBrowserUploadTicket(ticket);

		const [first, second] = file(LOCATOR).getSignedUrl.mock.calls.map(([config]) => config);
		expect(first).toMatchObject({
			action: "write",
			contentType: "image/png",
			extensionHeaders: { "x-goog-meta-file-id": "f-1", "x-goog-meta-category": "USER_AVATAR", "x-goog-meta-uploaded-by-id": "u-1" },
		});
		expect(second).toMatchObject({ extensionHeaders: { "x-goog-meta-file-id": "", "x-goog-meta-category": "", "x-goog-meta-uploaded-by-id": "" } });
	});

	it("describes an object, answers null for a missing one, and passes on any other failure", async () => {
		const { fileOf, file } = filesOf();
		file(LOCATOR)
			.getMetadata.mockResolvedValueOnce([{ size: 12, contentType: "image/png", generation: "3" }, {}])
			.mockResolvedValueOnce([{}, {}])
			.mockRejectedValueOnce(notFound())
			.mockRejectedValueOnce(new Error("quota exceeded"));
		const adapter = new FirebaseObjectStorageAdapter(BUCKET, fileOf);

		await expect(adapter.headObject(LOCATOR)).resolves.toStrictEqual({ sizeBytes: 12, mimeType: "image/png", checksumSha256Hex: null, revision: "3" });
		await expect(adapter.headObject(LOCATOR)).resolves.toStrictEqual({ sizeBytes: 0, mimeType: null, checksumSha256Hex: null, revision: null });
		await expect(adapter.headObject(LOCATOR)).resolves.toBeNull();
		await expect(adapter.headObject(LOCATOR)).rejects.toThrow("quota exceeded");
	});

	it("publishes an asset behind a fresh download token, and withdraws it by revoking the token", async () => {
		const { fileOf, file } = filesOf();
		file(LOCATOR)
			.setMetadata.mockResolvedValueOnce([{}])
			.mockResolvedValueOnce([{}])
			.mockResolvedValueOnce([{}])
			.mockRejectedValueOnce(notFound())
			.mockRejectedValueOnce(new Error("quota exceeded"));
		const adapter = new FirebaseObjectStorageAdapter(BUCKET, fileOf);

		const published = await adapter.publishAsset({ locator: { ...LOCATOR, revision: "4" }, fileId: "f-1", mimeType: "image/png", fileName: 'a "b".png' });
		const unrevised = await adapter.publishAsset({ locator: LOCATOR, fileId: "f-1", mimeType: "image/png", fileName: "a.png" });
		await expect(adapter.unpublishAsset({ locator: LOCATOR, fileId: "f-1" })).resolves.toStrictEqual({ cachedObjectKeys: [] });
		await expect(adapter.unpublishAsset({ locator: LOCATOR, fileId: "f-1" })).resolves.toStrictEqual({ cachedObjectKeys: [] });
		await expect(adapter.unpublishAsset({ locator: LOCATOR, fileId: "f-1" })).rejects.toThrow("quota exceeded");

		expect(published.publicUrl).toMatch(
			/^https:\/\/firebasestorage\.googleapis\.com\/v0\/b\/app\.appspot\.com\/o\/users%2Fu-1%2Favatar%2Fa%20b\.png\?alt=media&token=[0-9a-f-]{36}$/u,
		);
		expect(published.revision).toBe("4");
		expect(unrevised.revision).toBeNull();
		const [[publishMetadata] = [], , [withdrawMetadata] = []] = file(LOCATOR).setMetadata.mock.calls;
		expect(publishMetadata).toMatchObject({ contentType: "image/png", contentDisposition: 'inline; filename="a _b_.png"' });
		expect(withdrawMetadata).toStrictEqual({ metadata: { firebaseStorageDownloadTokens: null } });
	});
});
