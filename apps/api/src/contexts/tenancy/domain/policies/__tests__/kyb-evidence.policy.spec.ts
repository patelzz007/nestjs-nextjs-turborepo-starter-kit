import { describe, expect, it } from "vitest";

import { evidenceAllClean, evidenceNeedsAction, kybDocumentScanStatusOf, kybEvidenceRejectionOf, type KybEvidenceFile } from "../kyb-evidence.policy";

const TENANT = "tenant-1";
const FILE: KybEvidenceFile = { id: "file-1", category: "MERCHANT_KYB", tenantId: TENANT, uploadedById: "user-1", status: "READY", scanStatus: "CLEAN" };

describe("kybDocumentScanStatusOf", () => {
	it("calls a quarantined or infected file infected, a failed scan failed, a clean ready file clean, and anything else scanning", () => {
		expect(kybDocumentScanStatusOf({ status: "QUARANTINED", scanStatus: null })).toBe("INFECTED");
		expect(kybDocumentScanStatusOf({ status: "READY", scanStatus: "INFECTED" })).toBe("INFECTED");
		expect(kybDocumentScanStatusOf({ status: "FAILED", scanStatus: null })).toBe("SCAN_FAILED");
		expect(kybDocumentScanStatusOf({ status: "READY", scanStatus: "CLEAN" })).toBe("CLEAN");
		expect(kybDocumentScanStatusOf({ status: "READY", scanStatus: "NOT_SCANNED" })).toBe("SCANNING");
		expect(kybDocumentScanStatusOf({ status: "SCANNING", scanStatus: "SCANNING" })).toBe("SCANNING");
	});
});

describe("kybEvidenceRejectionOf", () => {
	it("accepts a submittable KYB file of the same tenant", () => {
		expect(kybEvidenceRejectionOf(FILE, TENANT)).toBeNull();
		expect(kybEvidenceRejectionOf({ ...FILE, status: "SCANNING" }, TENANT)).toBeNull();
		expect(kybEvidenceRejectionOf({ ...FILE, status: "PROCESSING" }, TENANT)).toBeNull();
	});

	it("calls a missing file, another category or another tenant's file invalid", () => {
		expect(kybEvidenceRejectionOf(undefined, TENANT)).toBe("INVALID");
		expect(kybEvidenceRejectionOf({ ...FILE, category: "BROADCAST_IMAGE" }, TENANT)).toBe("INVALID");
		expect(kybEvidenceRejectionOf({ ...FILE, tenantId: "tenant-2" }, TENANT)).toBe("INVALID");
	});

	it("calls an upload not yet completed incomplete, and a quarantined or failed one not submittable", () => {
		expect(kybEvidenceRejectionOf({ ...FILE, status: "PENDING" }, TENANT)).toBe("INCOMPLETE");
		expect(kybEvidenceRejectionOf({ ...FILE, status: "QUARANTINED" }, TENANT)).toBe("NOT_SUBMITTABLE");
		expect(kybEvidenceRejectionOf({ ...FILE, status: "FAILED" }, TENANT)).toBe("NOT_SUBMITTABLE");
	});
});

describe("evidence summaries", () => {
	it("needs merchant action for an infected or failed document", () => {
		expect(evidenceNeedsAction(["CLEAN", "INFECTED"])).toBe(true);
		expect(evidenceNeedsAction(["SCAN_FAILED"])).toBe(true);
		expect(evidenceNeedsAction(["CLEAN", "SCANNING"])).toBe(false);
	});

	it("is all clean only when there is at least one document and every one is clean", () => {
		expect(evidenceAllClean(["CLEAN", "CLEAN"])).toBe(true);
		expect(evidenceAllClean(["CLEAN", "SCANNING"])).toBe(false);
		expect(evidenceAllClean([])).toBe(false);
	});
});
