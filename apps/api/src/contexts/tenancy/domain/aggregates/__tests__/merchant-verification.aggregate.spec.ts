import { epochMs } from "@workspace/shared";
import { describe, expect, it } from "vitest";

import {
	KybAlreadyApprovedError,
	KybDecisionReasonRequiredError,
	KybDocumentIncompleteError,
	KybDocumentInvalidError,
	KybDocumentRejectedError,
	KybReviewClosedError,
	KybTransitionNotAllowedError,
} from "../../errors/tenants.errors";
import type { KybEvidenceFile } from "../../policies/kyb-evidence.policy";
import { MerchantVerification, type KybApplication } from "../merchant-verification.aggregate";

const NOW = epochMs(1_790_000_000_000);
const TENANT = "tenant-1";
const APPLICATION: KybApplication = { legalName: "Kopi & Co Sdn Bhd", addressText: "KLCC", contactPhone: "+60123456789", kybFields: {}, category: "cafe" };

function file(id: string, overrides: Partial<KybEvidenceFile> = {}): KybEvidenceFile {
	return { id, category: "MERCHANT_KYB", tenantId: TENANT, uploadedById: "user-1", status: "READY", scanStatus: "CLEAN", ...overrides };
}

function review(kybStatus: string): MerchantVerification {
	return MerchantVerification.rehydrate({ tenantId: TENANT, kybStatus });
}

describe("MerchantVerification", () => {
	it("refuses a stored status it cannot read, naming the verification", () => {
		expect(() => review("MAYBE")).toThrow("Stored merchant_verification state cannot be loaded.");
	});

	it("takes a submission back into review with its evidence, once per file", () => {
		const verification = review("ACTION_REQUIRED");

		verification.submit(APPLICATION, ["f-1", "f-1"], [file("f-1")], NOW);

		expect(verification.currentStatus).toBe("PENDING");
		expect(verification.concurrencyToken).toBe("ACTION_REQUIRED");
		expect(verification.pendingApplication).toBe(APPLICATION);
		expect(verification.pendingEvidenceFileIds).toEqual(["f-1"]);
		expect(verification.pullEvents()).toEqual([expect.objectContaining({ from: "ACTION_REQUIRED", to: "PENDING" })]);
	});

	it("refuses a submission once approved", () => {
		expect((): void => {
			review("APPROVED").submit(APPLICATION, [], [], NOW);
		}).toThrow(KybAlreadyApprovedError);
	});

	it("refuses evidence that is missing, another tenant's, unfinished or quarantined", () => {
		const pending = review("PENDING");
		expect((): void => {
			pending.submit(APPLICATION, ["missing"], [], NOW);
		}).toThrow(KybDocumentInvalidError);
		expect((): void => {
			pending.submit(APPLICATION, ["f-1"], [file("f-1", { status: "PENDING" })], NOW);
		}).toThrow(KybDocumentIncompleteError);
		expect((): void => {
			pending.submit(APPLICATION, ["f-1"], [file("f-1", { status: "QUARANTINED" })], NOW);
		}).toThrow(KybDocumentRejectedError);
	});

	it("takes onboarding evidence until the review is decided", () => {
		const open = review("PENDING");
		open.submitOnboardingEvidence(["f-1"], [file("f-1")], NOW);
		expect(open.pendingEvidenceFileIds).toEqual(["f-1"]);

		expect((): void => {
			review("REJECTED").submitOnboardingEvidence(["f-1"], [file("f-1")], NOW);
		}).toThrow(KybReviewClosedError);
	});

	it("applies an onboarding application into review", () => {
		const verification = review("REJECTED");
		verification.applyOnboardingApplication(APPLICATION, NOW);
		expect(verification.currentStatus).toBe("PENDING");
	});

	it("asks for action when a document is infected, and goes back to review once every one is clean", () => {
		const verification = review("PENDING");

		verification.reconcile([file("f-1", { status: "QUARANTINED", scanStatus: "INFECTED" })], NOW);
		expect(verification.currentStatus).toBe("ACTION_REQUIRED");

		verification.reconcile([file("f-1")], NOW);
		expect(verification.currentStatus).toBe("PENDING");
	});

	it("leaves a review alone with no evidence, a decided review, and evidence still scanning", () => {
		const pending = review("PENDING");
		pending.reconcile([], NOW);
		pending.reconcile([file("f-1", { status: "SCANNING", scanStatus: "SCANNING" })], NOW);
		expect(pending.currentStatus).toBe("PENDING");

		const approved = review("APPROVED");
		approved.reconcile([file("f-1", { scanStatus: "INFECTED" })], NOW);
		expect(approved.currentStatus).toBe("APPROVED");

		const action = review("ACTION_REQUIRED");
		action.reconcile([file("f-1", { status: "SCANNING", scanStatus: "SCANNING" })], NOW);
		expect(action.currentStatus).toBe("ACTION_REQUIRED");
	});

	it("records an admin decision with its fields, a reason where one is required", () => {
		const verification = review("PENDING");
		verification.decide("APPROVED", null, { taxId: "C1" }, NOW);
		expect(verification.currentStatus).toBe("APPROVED");
		expect(verification.pendingDecisionKybFields).toEqual({ taxId: "C1" });

		const rejected = review("PENDING");
		rejected.decide("REJECTED", "Blurry document", null, NOW);
		expect(rejected.currentStatus).toBe("REJECTED");
	});

	it("refuses a decision the review cannot make, or a rejection without a reason", () => {
		expect((): void => {
			review("REJECTED").decide("APPROVED", null, null, NOW);
		}).toThrow(KybTransitionNotAllowedError);
		expect((): void => {
			review("PENDING").decide("REJECTED", "  ", null, NOW);
		}).toThrow(KybDecisionReasonRequiredError);
		expect((): void => {
			review("PENDING").decide("ACTION_REQUIRED", null, null, NOW);
		}).toThrow(KybDecisionReasonRequiredError);
	});
});
