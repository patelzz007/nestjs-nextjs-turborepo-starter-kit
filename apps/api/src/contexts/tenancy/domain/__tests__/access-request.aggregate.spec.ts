import { epochMs } from "@workspace/shared";
import { describe, expect, it } from "vitest";

import { CorruptAggregateStateError } from "../../../../platform/domain/errors/corrupt-aggregate-state.error";
import { AccessRequest } from "../aggregates/access-request.aggregate";
import { AccessRequestAlreadyReviewedError, AccessRequestPendingError, AlreadyMemberError } from "../errors/tenants.errors";
import { AccessRequestReviewed } from "../events/tenants.events";

const NOW = epochMs(1_792_368_000_000);
const REVIEWER = "manager-1";
const FREE = { isMember: false, hasPendingRequest: false };

function stored(status: string): AccessRequest {
	return AccessRequest.rehydrate({ id: "req-1", tenantId: "tenant-1", userId: "user-1", status, message: "Please", createdAt: NOW });
}

describe("AccessRequest", () => {
	it("opens a new pending request with nothing reviewed yet", () => {
		const request = AccessRequest.open("req-2", "tenant-1", "user-2", null, FREE);

		expect([request.id, request.tenantId, request.requesterUserId, request.message]).toStrictEqual(["req-2", "tenant-1", "user-2", null]);
		expect(request.currentStatus).toBe("PENDING");
		expect(request.concurrencyToken).toBeNull();
		expect(request.reviewStamp).toBeNull();
	});

	it("refuses a request from someone who is already a member", () => {
		expect(() => AccessRequest.open("req-2", "tenant-1", "user-2", null, { isMember: true, hasPendingRequest: false })).toThrow(new AlreadyMemberError("Already a member"));
	});

	it("refuses a second request while one is pending", () => {
		expect(() => AccessRequest.open("req-2", "tenant-1", "user-2", null, { isMember: false, hasPendingRequest: true })).toThrow(AccessRequestPendingError);
	});

	it("loads a stored request with its status as the concurrency token", () => {
		const request = stored("APPROVED");

		expect(request.currentStatus).toBe("APPROVED");
		expect(request.concurrencyToken).toBe("APPROVED");
	});

	it("refuses a status it does not know, naming the access request", () => {
		expect(() => stored("WITHDRAWN")).toThrow(new CorruptAggregateStateError("access_request", "req-1"));
	});

	it.each([
		["approve", "APPROVED", true],
		["reject", "REJECTED", false],
	])("can %s a pending request once, stamping the reviewer and recording the decision", (decision, status, approved) => {
		const request = stored("PENDING");

		if (decision === "approve") {
			request.approve(REVIEWER, NOW);
		} else {
			request.reject(REVIEWER, NOW);
		}

		expect(request.currentStatus).toBe(status);
		expect(request.reviewStamp).toStrictEqual({ reviewedByUserId: REVIEWER, reviewedAt: NOW });
		expect(request.pullEvents()).toStrictEqual([new AccessRequestReviewed(NOW, "req-1", approved)]);
		expect(() => {
			request.approve(REVIEWER, NOW);
		}).toThrow(AccessRequestAlreadyReviewedError);
	});
});
