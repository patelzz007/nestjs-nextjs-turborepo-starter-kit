// @vitest-environment jsdom
// Submitting business verification through the real API client: each document is uploaded and waited on until its
// scan says READY, then the details are submitted with the uploaded files; the onboarding invite uploads its
// documents in one batch.
import {
	epochMs,
	type CreateFileUploadUrlResponse,
	type FileDetailResponse,
	type FileStatus,
	type MerchantKybProfileResponse,
	type MerchantKybSubmissionFormInput,
} from "@workspace/shared";
import { afterEach, describe, expect, it, vi } from "vitest";

import { envelopeResponse, jsonBodyOf, routedFetch, testApiClient, type FetchRoute, type RoutedCall } from "../../../../../testing/routed-fetch";
import { submitMerchantKyb, submitMerchantOnboardingDocuments } from "../multipart";
import { validateMerchantKybFile } from "../pending-document";

const TENANT_SLUG = "acme-coffee";
const INVITE_TOKEN = "invite-token-123456";
const FILE_IDS = ["4d9a3f5e-2f6b-4c55-8f0c-9a4b1c2d3e41", "4d9a3f5e-2f6b-4c55-8f0c-9a4b1c2d3e42"];

const FIELDS: MerchantKybSubmissionFormInput = {
	businessName: "Acme Coffee",
	legalName: "Acme Coffee Sdn Bhd",
	addressText: "1 Jalan Ampang",
	contactPhone: "+60312345678",
	registrationNo: "202601000001",
	taxId: "C1234567890",
	documentType: "SSM",
};

const PROFILE: MerchantKybProfileResponse = {
	tenantId: "0193f2c4-0000-7000-8000-000000000001",
	businessName: "Acme Coffee",
	legalName: "Acme Coffee Sdn Bhd",
	addressText: "1 Jalan Ampang",
	contactPhone: "+60312345678",
	contactEmail: "owner@acme.example",
	city: "KUALA_LUMPUR",
	kybStatus: "PENDING",
	kybFields: null,
	documents: [],
	status: "ONBOARDING",
};

function document(name: string): ReturnType<typeof validateMerchantKybFile> {
	return validateMerchantKybFile(new File([`%PDF-1.7 ${name}`], name, { type: "application/pdf" }));
}

function ticket(fileId: string): CreateFileUploadUrlResponse {
	return { fileId, objectPath: `tmp/${fileId}.pdf`, expiresIn: 300, method: "PUT", uploadUrl: `http://storage.test/${fileId}` };
}

/** The file id in a `/files/:fileId…` path. */
function fileIdOf(call: RoutedCall): string {
	return /\/files\/(?<fileId>[^/]+)/u.exec(call.url.pathname)?.groups?.fileId ?? "";
}

function fileRecord(fileId: string, status: FileStatus): FileDetailResponse {
	return {
		file: {
			id: fileId,
			category: "MERCHANT_KYB",
			visibility: "PRIVATE",
			originalName: "doc.pdf",
			mimeType: "application/pdf",
			sizeBytes: 8,
			status,
			scanStatus: null,
			publicUrl: null,
			uploadedAt: epochMs(0),
		},
	};
}

const STORAGE_ROUTE: FetchRoute = { method: "PUT", path: /^\/[0-9a-f-]+$/u, answer: (): Response => new Response(null, { status: 200 }) };

function pathsOf(calls: readonly RoutedCall[]): string[] {
	return calls.map((call: RoutedCall): string => `${call.method} ${call.url.pathname.replace(/^\/api\/v\d+/u, "")}`);
}

afterEach((): void => {
	vi.unstubAllGlobals();
});

describe("submitMerchantKyb", () => {
	it("uploads every document, waits for a scanning one to be READY, then submits the details with their ids", async () => {
		const tickets = [...FILE_IDS];
		const network = routedFetch([
			{ method: "POST", path: /\/tenants\/acme-coffee\/files\/upload-url$/u, answer: (): Response => envelopeResponse(ticket(tickets.shift() ?? "")) },
			STORAGE_ROUTE,
			{
				method: "POST",
				path: /\/files\/[^/]+\/complete$/u,
				// The first document is still being scanned when its upload completes; the second is clean at once.
				answer: (call: RoutedCall): Response => envelopeResponse(fileRecord(fileIdOf(call), fileIdOf(call) === FILE_IDS.at(0) ? "SCANNING" : "READY")),
			},
			{ method: "GET", path: /\/files\/[^/]+$/u, answer: (call: RoutedCall): Response => envelopeResponse(fileRecord(fileIdOf(call), "READY")) },
			{ method: "PATCH", path: /\/tenants\/acme-coffee\/kyb$/u, answer: (): Response => envelopeResponse(PROFILE) },
		]);
		vi.stubGlobal("fetch", network.fetch);

		await expect(submitMerchantKyb(testApiClient(), TENANT_SLUG, FIELDS, [document("ssm.pdf"), document("bank.pdf")])).resolves.toStrictEqual(PROFILE);

		expect(pathsOf(network.calls)).toEqual([
			"POST /tenants/acme-coffee/files/upload-url",
			`PUT /${FILE_IDS.at(0) ?? ""}`,
			`POST /files/${FILE_IDS.at(0) ?? ""}/complete`,
			`GET /files/${FILE_IDS.at(0) ?? ""}`,
			"POST /tenants/acme-coffee/files/upload-url",
			`PUT /${FILE_IDS.at(1) ?? ""}`,
			`POST /files/${FILE_IDS.at(1) ?? ""}/complete`,
			"PATCH /tenants/acme-coffee/kyb",
		]);
		expect(jsonBodyOf(network.calls.at(-1))).toMatchObject({ ...FIELDS, documentFileIds: FILE_IDS });
	});
});

describe("submitMerchantOnboardingDocuments", () => {
	function onboardingRoutes(uploads: readonly string[]): ReturnType<typeof routedFetch> {
		return routedFetch([
			{ method: "POST", path: /\/tenants\/onboarding\/documents\/upload-urls$/u, answer: (): Response => envelopeResponse({ uploads: uploads.map(ticket) }) },
			STORAGE_ROUTE,
			{ method: "POST", path: /\/tenants\/onboarding\/documents\/upload-complete-batch$/u, answer: (): Response => envelopeResponse({ fileIds: [...uploads] }) },
			{ method: "POST", path: /\/tenants\/onboarding\/documents\/submit$/u, answer: (): Response => envelopeResponse({ success: true }) },
		]);
	}

	it("does nothing without documents", async () => {
		const network = onboardingRoutes(FILE_IDS);
		vi.stubGlobal("fetch", network.fetch);

		await submitMerchantOnboardingDocuments(testApiClient("web"), INVITE_TOKEN, []);

		expect(network.calls).toEqual([]);
	});

	it("asks for every ticket at once, uploads each file, completes the batch and attaches it to the invite", async () => {
		const network = onboardingRoutes(FILE_IDS);
		vi.stubGlobal("fetch", network.fetch);

		await submitMerchantOnboardingDocuments(testApiClient("web"), INVITE_TOKEN, [document("ssm.pdf"), document("bank.pdf")]);

		expect(pathsOf(network.calls)).toEqual([
			"POST /tenants/onboarding/documents/upload-urls",
			`PUT /${FILE_IDS.at(0) ?? ""}`,
			`PUT /${FILE_IDS.at(1) ?? ""}`,
			"POST /tenants/onboarding/documents/upload-complete-batch",
			"POST /tenants/onboarding/documents/submit",
		]);
		expect(jsonBodyOf(network.calls.at(0))).toMatchObject({ token: INVITE_TOKEN, files: [{ fileName: "ssm.pdf" }, { fileName: "bank.pdf" }] });
		expect(jsonBodyOf(network.calls.at(-1))).toStrictEqual({ token: INVITE_TOKEN, documentFileIds: FILE_IDS });
	});

	it("refuses an answer with more tickets than documents instead of uploading the wrong files", async () => {
		const network = onboardingRoutes(FILE_IDS);
		vi.stubGlobal("fetch", network.fetch);

		await expect(submitMerchantOnboardingDocuments(testApiClient("web"), INVITE_TOKEN, [document("ssm.pdf")])).rejects.toThrow(
			"Upload ticket count does not match selected documents.",
		);
		expect(network.calls.some((call: RoutedCall) => call.method === "PUT")).toBe(false);
	});

	it("refuses an answer with fewer tickets than documents instead of silently leaving one out", async () => {
		const network = onboardingRoutes(FILE_IDS.slice(0, 1));
		vi.stubGlobal("fetch", network.fetch);

		await expect(submitMerchantOnboardingDocuments(testApiClient("web"), INVITE_TOKEN, [document("ssm.pdf"), document("bank.pdf")])).rejects.toThrow(
			"Upload ticket count does not match selected documents.",
		);
		expect(network.calls.some((call: RoutedCall) => call.method === "PUT")).toBe(false);
	});
});
