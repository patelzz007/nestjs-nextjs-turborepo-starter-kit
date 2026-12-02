import type { MerchantKybProfileResponse } from "@workspace/shared";
import { afterEach, describe, expect, it, vi } from "vitest";

import { formatKybDocumentSize, hasSubmittedMerchantKyb, isKybDocumentPreviewable, openExternalDocument, readProfileKybDocuments } from "../document-utils";
import { kybStatusVariant, profileToFieldValues, readKybStringField, readTenantString } from "../verification-profile-utils";

const PROFILE: MerchantKybProfileResponse = {
	tenantId: "0193f2c4-0000-7000-8000-000000000001",
	businessName: "Acme Coffee",
	legalName: null,
	addressText: "1 Jalan Ampang",
	contactPhone: "",
	contactEmail: "owner@acme.example",
	city: "KUALA_LUMPUR",
	kybStatus: "PENDING",
	kybFields: null,
	documents: [],
	status: "ONBOARDING",
};

const SUBMITTED: MerchantKybProfileResponse = {
	...PROFILE,
	kybFields: { registrationNo: "202601000001", taxId: 1_234, documentType: null, submittedAt: 1_786_428_000_000, extra: { nested: true } },
};

afterEach((): void => {
	vi.unstubAllGlobals();
});

describe("readTenantString", () => {
	it("reads a filled value, and nothing for a missing or empty one", () => {
		expect(readTenantString("Acme")).toBe("Acme");
		expect(readTenantString(null)).toBe("");
		expect(readTenantString("")).toBe("");
	});
});

describe("readKybStringField", () => {
	it("reads a submitted field as text (numbers too), and nothing for a missing, null or non-text field", () => {
		expect(readKybStringField(SUBMITTED, "registrationNo")).toBe("202601000001");
		expect(readKybStringField(SUBMITTED, "taxId")).toBe("1234");
		expect(readKybStringField(SUBMITTED, "documentType")).toBe("");
		expect(readKybStringField(SUBMITTED, "extra")).toBe("");
		expect(readKybStringField(SUBMITTED, "absent")).toBe("");
		expect(readKybStringField(PROFILE, "registrationNo")).toBe("");
	});
});

describe("profileToFieldValues", () => {
	it("fills the form from the profile and its submitted fields, with no documents picked", () => {
		expect(profileToFieldValues(SUBMITTED)).toStrictEqual({
			businessName: "Acme Coffee",
			legalName: "",
			addressText: "1 Jalan Ampang",
			contactPhone: "",
			registrationNo: "202601000001",
			taxId: "1234",
			documentType: "",
			documents: [],
		});
	});
});

describe("kybStatusVariant", () => {
	it("marks approval, flags a rejection or a request for action, and leaves the rest neutral", () => {
		expect(kybStatusVariant("APPROVED")).toBe("default");
		expect(kybStatusVariant("REJECTED")).toBe("destructive");
		expect(kybStatusVariant("ACTION_REQUIRED")).toBe("destructive");
		expect(kybStatusVariant("PENDING")).toBe("outline");
	});
});

describe("document utils", () => {
	it("knows a verification was submitted only once it has a submission time", () => {
		expect(hasSubmittedMerchantKyb(SUBMITTED)).toBe(true);
		expect(hasSubmittedMerchantKyb({ ...SUBMITTED, kybFields: { submittedAt: null } })).toBe(false);
		expect(hasSubmittedMerchantKyb({ ...SUBMITTED, kybFields: {} })).toBe(false);
		expect(hasSubmittedMerchantKyb(PROFILE)).toBe(false);
	});

	it("lists the profile's documents", () => {
		expect(readProfileKybDocuments(PROFILE)).toBe(PROFILE.documents);
	});

	it("sizes a document in B, KB or MB", () => {
		expect(formatKybDocumentSize(512)).toBe("512 B");
		expect(formatKybDocumentSize(2_048)).toBe("2 KB");
		expect(formatKybDocumentSize(3_670_016)).toBe("3.5 MB");
	});

	it("previews every document type a KYB upload may have (PDFs and images)", () => {
		expect(isKybDocumentPreviewable("application/pdf")).toBe(true);
		expect(isKybDocumentPreviewable("image/avif")).toBe(true);
	});

	it("opens a document in a new tab without giving it the opener", () => {
		const open = vi.fn<(url: string, target: string, features: string) => null>().mockReturnValue(null);
		vi.stubGlobal("window", { open });

		openExternalDocument("https://storage.test/doc.pdf");

		expect(open).toHaveBeenCalledWith("https://storage.test/doc.pdf", "_blank", "noopener,noreferrer");
	});
});
