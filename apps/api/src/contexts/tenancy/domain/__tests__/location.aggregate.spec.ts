import { epochMs } from "@workspace/shared";
import { describe, expect, it } from "vitest";

import { CorruptAggregateStateError } from "../../../../platform/domain/errors/corrupt-aggregate-state.error";
import { Location, type LocationState } from "../aggregates/location.aggregate";
import { LocationRequestQuotaExceededError, LocationStatusConflictError, PrimaryLocationCloseRefusedError } from "../errors/tenants.errors";
import { LocationStatusChanged } from "../events/tenants.events";
import { MAX_PENDING_LOCATION_REQUESTS_PER_TENANT } from "../policies/location-request-quota.policy";

const NOW = epochMs(1_792_368_000_000);
const TENANT = "tenant-1";
const MEMBER = "member-1";
const ADMIN = "admin-1";
const DETAILS = { name: "  Bukit Bintang  ", addressText: "  12 Jalan Bintang  ", contactPhone: " +60123456789 " };

function stored(overrides: Partial<LocationState> = {}): Location {
	return Location.rehydrate({
		id: "loc-1",
		tenantId: TENANT,
		name: "Bukit Bintang",
		addressText: null,
		city: null,
		contactPhone: null,
		status: "ACTIVE",
		rejectionReason: null,
		isPrimary: false,
		requestedByUserId: null,
		reviewedByUserId: null,
		reviewedAt: null,
		...overrides,
	});
}

/** Each recorded status change as `[from, to]`; any other event fails the test. */
function statusChanges(location: Location): readonly (readonly (string | null)[])[] {
	return location.pullEvents().map((event): readonly (string | null)[] => {
		expect(event).toBeInstanceOf(LocationStatusChanged);
		return event instanceof LocationStatusChanged ? [event.from, event.to] : [];
	});
}

describe("Location.rehydrate", () => {
	it("loads a stored store with its status as the concurrency token", () => {
		const location = stored({ status: "REJECTED" });

		expect(location.status).toBe("REJECTED");
		expect(location.concurrencyToken).toBe("REJECTED");
		expect(location.pullEvents()).toEqual([]);
	});

	it("refuses a status it does not know, naming the location", () => {
		expect(() => stored({ status: "ARCHIVED" })).toThrow(new CorruptAggregateStateError("location", "loc-1"));
	});
});

describe("Location requests", () => {
	it("proposes a trimmed store request that waits for review and records its first status", () => {
		const location = Location.propose("loc-2", TENANT, DETAILS, "MELAKA", MEMBER, MAX_PENDING_LOCATION_REQUESTS_PER_TENANT - 1, NOW);

		expect(location.concurrencyToken).toBeNull();
		expect(location.snapshot()).toStrictEqual({
			id: "loc-2",
			tenantId: TENANT,
			isPrimary: false,
			closure: null,
			name: "Bukit Bintang",
			addressText: "12 Jalan Bintang",
			contactPhone: " +60123456789 ",
			city: "MELAKA",
			status: "PENDING_APPROVAL",
			rejectionReason: null,
			requestedByUserId: MEMBER,
			reviewedByUserId: null,
			reviewedAt: null,
		});
		expect(statusChanges(location)).toEqual([[null, "PENDING_APPROVAL"]]);
	});

	it("refuses a request once the tenant already has the most allowed waiting", () => {
		expect(() => Location.propose("loc-2", TENANT, DETAILS, null, MEMBER, MAX_PENDING_LOCATION_REQUESTS_PER_TENANT, NOW)).toThrow(LocationRequestQuotaExceededError);
	});

	it("lets an admin add a store approved at once, reviewed by themself", () => {
		const location = Location.createByAdmin("loc-3", TENANT, DETAILS, "KUALA_LUMPUR", true, ADMIN, NOW);

		expect(location.snapshot()).toMatchObject({ status: "ACTIVE", requestedByUserId: ADMIN, reviewedByUserId: ADMIN, reviewedAt: NOW });
		expect(statusChanges(location)).toEqual([[null, "ACTIVE"]]);
	});

	it("lets an admin add a store left for review", () => {
		const location = Location.createByAdmin("loc-3", TENANT, DETAILS, null, false, ADMIN, NOW);

		expect(location.snapshot()).toMatchObject({ status: "PENDING_APPROVAL", requestedByUserId: ADMIN, reviewedByUserId: null, reviewedAt: null });
	});
});

describe("Location primary store from onboarding", () => {
	it("creates the active primary store with a trimmed phone", () => {
		const location = Location.primaryFromOnboarding("loc-p", TENANT, DETAILS, "MELAKA", MEMBER, NOW);

		expect(location.isPrimary).toBe(true);
		expect(location.snapshot()).toMatchObject({ status: "ACTIVE", contactPhone: "+60123456789", reviewedByUserId: MEMBER, reviewedAt: NOW });
	});

	it("keeps a missing phone missing", () => {
		const location = Location.primaryFromOnboarding("loc-p", TENANT, { ...DETAILS, contactPhone: null }, "MELAKA", MEMBER, NOW);

		expect(location.snapshot().contactPhone).toBeNull();
	});

	it("completes an address-less primary store, recording the move to ACTIVE", () => {
		const location = stored({ isPrimary: true, status: "PENDING_APPROVAL" });

		location.completePrimaryFromOnboarding(DETAILS, "KUALA_LUMPUR", MEMBER, NOW);

		expect(location.snapshot()).toMatchObject({
			name: "Bukit Bintang",
			addressText: "12 Jalan Bintang",
			contactPhone: "+60123456789",
			city: "KUALA_LUMPUR",
			status: "ACTIVE",
			reviewedByUserId: MEMBER,
			reviewedAt: NOW,
		});
		expect(statusChanges(location)).toEqual([["PENDING_APPROVAL", "ACTIVE"]]);
	});

	it("completes an already active primary store without a phone and without a status event", () => {
		const location = stored({ isPrimary: true, status: "ACTIVE", contactPhone: "+6011" });

		location.completePrimaryFromOnboarding({ ...DETAILS, contactPhone: null }, "MELAKA", MEMBER, NOW);

		expect(location.snapshot().contactPhone).toBeNull();
		expect(location.pullEvents()).toEqual([]);
	});
});

describe("Location review and resubmission", () => {
	it("resubmits a rejected request with corrected details, clearing the old review", () => {
		const location = stored({ status: "REJECTED", rejectionReason: "Blurry photo", reviewedByUserId: ADMIN, reviewedAt: NOW });

		location.resubmit(DETAILS, MEMBER, NOW);

		expect(location.snapshot()).toMatchObject({
			name: "Bukit Bintang",
			contactPhone: " +60123456789 ",
			status: "PENDING_APPROVAL",
			rejectionReason: null,
			requestedByUserId: MEMBER,
			reviewedByUserId: null,
			reviewedAt: null,
		});
		expect(statusChanges(location)).toEqual([["REJECTED", "PENDING_APPROVAL"]]);
	});

	it.each(["PENDING_APPROVAL", "ACTIVE", "INACTIVE"])("refuses to resubmit a %s store", (status) => {
		expect(() => {
			stored({ status }).resubmit(DETAILS, MEMBER, NOW);
		}).toThrow(new LocationStatusConflictError("Only rejected store requests can be edited and resubmitted"));
	});

	it("approves a pending request, dropping any reason given", () => {
		const location = stored({ status: "PENDING_APPROVAL" });

		location.review(true, "ignored", ADMIN, NOW);

		expect(location.snapshot()).toMatchObject({ status: "ACTIVE", rejectionReason: null, reviewedByUserId: ADMIN, reviewedAt: NOW });
		expect(statusChanges(location)).toEqual([["PENDING_APPROVAL", "ACTIVE"]]);
	});

	it("rejects a pending request with the reviewer's reason", () => {
		const location = stored({ status: "PENDING_APPROVAL" });

		location.review(false, "Address not found", ADMIN, NOW);

		expect(location.snapshot()).toMatchObject({ status: "REJECTED", rejectionReason: "Address not found" });
	});

	it.each([true, false])("refuses to review a store that is not pending (approve: %s)", (approve) => {
		expect(() => {
			stored({ status: "ACTIVE" }).review(approve, null, ADMIN, NOW);
		}).toThrow(new LocationStatusConflictError("Only pending store requests can be reviewed"));
	});
});

describe("Location.close", () => {
	it("closes a store for good, keeping who closed it and why", () => {
		const location = stored({ status: "ACTIVE" });

		location.close("Lease ended", ADMIN, NOW);

		expect(location.snapshot()).toMatchObject({ status: "INACTIVE", closure: { reason: "Lease ended", closedByUserId: ADMIN, closedAt: NOW } });
		expect(statusChanges(location)).toEqual([["ACTIVE", "INACTIVE"]]);
	});

	it("still records the closure of a store that is already inactive", () => {
		const location = stored({ status: "INACTIVE" });

		location.close("Duplicate", ADMIN, NOW);

		expect(statusChanges(location)).toEqual([["INACTIVE", "INACTIVE"]]);
	});

	it("refuses to close the primary store", () => {
		expect(() => {
			stored({ isPrimary: true }).close("No", ADMIN, NOW);
		}).toThrow(PrimaryLocationCloseRefusedError);
	});
});
