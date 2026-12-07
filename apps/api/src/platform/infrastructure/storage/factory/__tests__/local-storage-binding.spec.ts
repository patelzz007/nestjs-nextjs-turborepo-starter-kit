import { join } from "node:path";

import { LocalObjectStorageAdapter, LocalTransferTokenService } from "@kit/storage/local";
import { describe, expect, it } from "vitest";
import { ZodError } from "zod";

import { createTestTypedConfig } from "../../../../../../e2e/support/test-api-env";
import { admitLocalUploadMimeType, apiLocalStorageRoutes, LOCAL_STORAGE_ROOT, localObjectStorageOptions } from "../local-storage-binding";

// The kit's local driver is tested in @kit/storage; this covers the API's answers: its address, routes and the
// document types a local upload admits.

const FILE_ID = "550e8400-e29b-41d4-a716-446655440000";
const LOCATOR = { provider: "local", container: "local-private-bucket", path: "kyb/doc 1.pdf" } satisfies { provider: "local"; container: string; path: string };
const TTL_SECONDS = 60;

describe("apiLocalStorageRoutes", () => {
	it("puts the transfer endpoints at the API's own address", () => {
		const routes = apiLocalStorageRoutes(createTestTypedConfig({ HOST: "127.0.0.1", PORT: "8080" }));

		expect(routes.downloadEndpoint()).toBe("http://127.0.0.1:8080/api/v1/files/local-download");
		expect(routes.uploadEndpoint(FILE_ID)).toBe(`http://127.0.0.1:8080/api/v1/files/${FILE_ID}/local-upload`);
	});

	it("uses API_PUBLIC_URL when the API sits behind a proxy", () => {
		expect(apiLocalStorageRoutes(createTestTypedConfig({ API_PUBLIC_URL: "https://api.example.com/" })).downloadEndpoint()).toBe(
			"https://api.example.com/api/v1/files/local-download",
		);
	});

	it("names public assets by file id (and rendition) as a path on this API, without its address", () => {
		const routes = apiLocalStorageRoutes(createTestTypedConfig({ HOST: "127.0.0.1", PORT: "8080" }));

		// The address is added when the link is served (PublicUrlResolver), so a saved picture survives an address change.
		expect(routes.publicAssetPath(FILE_ID, undefined)).toBe(`/api/v1/files/${FILE_ID}/local-public`);
		expect(routes.publicAssetPath(FILE_ID, "THUMBNAIL")).toBe(`/api/v1/files/${FILE_ID}/variants/THUMBNAIL/local-public`);
	});

	it("escapes a file id that is not URL-safe", () => {
		expect(apiLocalStorageRoutes(createTestTypedConfig()).uploadEndpoint("a/b")).toMatch(/\/files\/a%2Fb\/local-upload$/u);
	});
});

describe("admitLocalUploadMimeType", () => {
	it("admits the API's document types and refuses any other", () => {
		expect(admitLocalUploadMimeType("application/pdf")).toBe("application/pdf");
		expect(() => admitLocalUploadMimeType("application/x-msdownload")).toThrow(ZodError);
	});
});

describe("localObjectStorageOptions", () => {
	it("binds the kit adapter to the API's root, routes and admission rule", async () => {
		const tokens = new LocalTransferTokenService();
		const options = localObjectStorageOptions(createTestTypedConfig({ HOST: "127.0.0.1", PORT: "8080" }), tokens);
		const adapter = new LocalObjectStorageAdapter(options);

		expect(options.root).toBe(LOCAL_STORAGE_ROOT);
		expect(LOCAL_STORAGE_ROOT).toBe(join(process.cwd(), ".object-storage"));
		await expect(adapter.getSignedDownloadUrl({ locator: LOCATOR, fileId: FILE_ID, expiresInSeconds: TTL_SECONDS })).resolves.toMatch(
			/^http:\/\/127\.0\.0\.1:8080\/api\/v1\/files\/local-download\?token=/u,
		);
		await expect(
			adapter.createBrowserUploadTicket({
				locator: LOCATOR,
				mimeType: "text/html",
				maxBytes: 1_024,
				checksumSha256: "a".repeat(64),
				expiresInSeconds: TTL_SECONDS,
				metadata: { fileId: FILE_ID },
			}),
		).rejects.toThrow(ZodError);
	});

	it("takes another root for tests", () => {
		expect(localObjectStorageOptions(createTestTypedConfig(), new LocalTransferTokenService(), "/tmp/objects").root).toBe("/tmp/objects");
	});
});
