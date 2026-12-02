// @vitest-environment jsdom
// The whole direct upload, through the real API client: checksum → ticket → bytes to storage → `files/complete`.
import { epochMs, MERCHANT_KYB_UPLOAD_POLICY, type CompleteFileUploadResponse, type CreateFileUploadUrlResponse } from "@workspace/shared";
import { afterEach, describe, expect, it, vi } from "vitest";

import { envelopeResponse, jsonBodyOf, routedFetch, testApiClient, type RoutedCall } from "../../../testing/routed-fetch";
import { calculateFileSha256Hex, toDocumentMimeType, uploadFileDirect, uploadTenantFileDirect } from "../direct-upload";
import { validatePendingFile } from "../pending-file";

const FILE_ID = "4d9a3f5e-2f6b-4c55-8f0c-9a4b1c2d3e4f";
const PRODUCT_ID = "0193f2c4-0000-7000-8000-0000000000aa";
const STORAGE_URL = "http://storage.test/upload";
/** SHA-256 of the bytes `%PDF-1.7`. */
const PDF_SHA256 = "86edbaa24831badfa0a8b04bb410141e2ee4182b6d0014493fe262a7a331c20b";

function pdf(): File {
	return new File(["%PDF-1.7"], "doc.pdf", { type: "application/pdf" });
}

function ticket(): CreateFileUploadUrlResponse {
	return { fileId: FILE_ID, objectPath: "tmp/doc.pdf", expiresIn: 300, method: "PUT", uploadUrl: STORAGE_URL, headers: { "Content-Type": "application/pdf" } };
}

function completed(): CompleteFileUploadResponse {
	return {
		file: {
			id: FILE_ID,
			category: "MERCHANT_KYB",
			visibility: "PRIVATE",
			originalName: "doc.pdf",
			mimeType: "application/pdf",
			sizeBytes: 8,
			status: "SCANNING",
			scanStatus: null,
			publicUrl: null,
			uploadedAt: epochMs(0),
		},
	};
}

function uploadRoutes(ticketPath: RegExp): ReturnType<typeof routedFetch> {
	return routedFetch([
		{ method: "POST", path: ticketPath, answer: (): Response => envelopeResponse(ticket()) },
		{ method: "PUT", path: /^\/upload$/u, answer: (): Response => new Response(null, { status: 200 }) },
		{ method: "POST", path: /\/files\/[^/]+\/complete$/u, answer: (): Response => envelopeResponse(completed()) },
	]);
}

afterEach((): void => {
	vi.unstubAllGlobals();
});

describe("calculateFileSha256Hex", () => {
	it("is the lowercase hex SHA-256 of the file's bytes", async () => {
		await expect(calculateFileSha256Hex(pdf())).resolves.toBe(PDF_SHA256);
	});
});

describe("uploadFileDirect", () => {
	it("asks for a ticket with the file's checksum and size, PUTs the bytes, then completes it", async () => {
		const network = uploadRoutes(/\/files\/upload-url$/u);
		vi.stubGlobal("fetch", network.fetch);

		const result = await uploadFileDirect(testApiClient(), { category: "PRODUCT_IMAGE", productId: PRODUCT_ID, fileName: "doc.pdf", mimeType: "application/pdf" }, pdf());

		expect(result).toStrictEqual({ fileId: FILE_ID, response: completed() });
		expect(network.calls.map((call: RoutedCall) => `${call.method} ${call.url.pathname}`)).toEqual([
			expect.stringMatching(/^POST .*\/files\/upload-url$/u),
			"PUT /upload",
			expect.stringMatching(/^POST .*\/files\/4d9a3f5e-2f6b-4c55-8f0c-9a4b1c2d3e4f\/complete$/u),
		]);
		expect(jsonBodyOf(network.calls.at(0))).toMatchObject({ category: "PRODUCT_IMAGE", sizeBytes: 8, checksumSha256: PDF_SHA256 });
		expect(jsonBodyOf(network.calls.at(-1))).toMatchObject({ checksumSha256: PDF_SHA256 });
	});
});

describe("uploadTenantFileDirect", () => {
	it("asks the tenant's own ticket route", async () => {
		const network = uploadRoutes(/\/tenants\/acme-coffee\/files\/upload-url$/u);
		vi.stubGlobal("fetch", network.fetch);

		await expect(
			uploadTenantFileDirect(testApiClient(), "acme-coffee", { category: "MERCHANT_KYB", fileName: "doc.pdf", mimeType: "application/pdf" }, pdf()),
		).resolves.toMatchObject({ fileId: FILE_ID });
	});
});

describe("toDocumentMimeType", () => {
	it("reads a supported type and refuses any other", () => {
		expect(toDocumentMimeType(pdf())).toBe("application/pdf");
		expect(() => toDocumentMimeType(new File(["x"], "x.exe", { type: "application/x-msdownload" }))).toThrow("Unsupported file type");
	});
});

describe("validatePendingFile", () => {
	it("accepts a file of an allowed type within the size limit", () => {
		expect(validatePendingFile(pdf(), MERCHANT_KYB_UPLOAD_POLICY)).toMatchObject({ fileName: "doc.pdf", mimeType: "application/pdf", sizeBytes: 8 });
	});

	it("refuses a file over the limit, naming the limit in MB", () => {
		const huge = new File(["x"], "big.pdf", { type: "application/pdf" });
		Object.defineProperty(huge, "size", { value: MERCHANT_KYB_UPLOAD_POLICY.maxBytesPerFile + 1 });

		expect(() => validatePendingFile(huge, MERCHANT_KYB_UPLOAD_POLICY)).toThrow(/^Each file must be \d+ MB or smaller\.$/u);
	});

	it("refuses an unknown type and a known type the policy does not allow", () => {
		expect(() => validatePendingFile(new File(["x"], "x.bin", { type: "application/octet-stream" }), MERCHANT_KYB_UPLOAD_POLICY)).toThrow(
			MERCHANT_KYB_UPLOAD_POLICY.invalidMimeMessage,
		);
		const narrow = { ...MERCHANT_KYB_UPLOAD_POLICY, allowedMimeTypes: ["image/png"] } satisfies typeof MERCHANT_KYB_UPLOAD_POLICY;
		expect(() => validatePendingFile(pdf(), narrow)).toThrow(MERCHANT_KYB_UPLOAD_POLICY.invalidMimeMessage);
	});
});
