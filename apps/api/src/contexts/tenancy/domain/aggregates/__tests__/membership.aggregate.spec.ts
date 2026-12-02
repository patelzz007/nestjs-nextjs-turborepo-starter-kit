import { epochMs } from "@workspace/shared";
import { describe, expect, it } from "vitest";

import { MemberCoversAllStoresError, MemberLastStoreError, OwnerProtectedError, TenantOwnerCannotLeaveError } from "../../errors/tenants.errors";
import { LocationScope } from "../../value-objects/location-scope.value-object";
import { Membership, type MembershipState } from "../membership.aggregate";

const NOW = epochMs(1_790_000_000_000);

function cashier(locationIds: readonly string[]): Membership {
	const state: MembershipState = {
		id: "m-1",
		tenantId: "t-1",
		userId: "u-1",
		role: "CASHIER",
		status: "ACTIVE",
		displayName: "Ada",
		scopeRows: locationIds.map((locationId) => ({ scopeType: "SELECTED", locationId })),
	};
	return Membership.rehydrate(state);
}

describe("Membership", () => {
	it("grants an owner every store, recording the new membership", () => {
		const owner = Membership.owner("m-1", "t-1", "u-1", NOW);

		expect(owner.role).toBe("OWNER");
		expect(owner.scope.coversAllLocations).toBe(true);
		expect(owner.changes).toEqual([{ kind: "created" }]);
		expect(owner.pullEvents()).toHaveLength(1);
	});

	it("refuses stored state it cannot read, naming the membership", () => {
		expect(() => Membership.rehydrate({ id: "m-1", tenantId: "t-1", userId: "u-1", role: "CHEF", status: "ACTIVE", displayName: null, scopeRows: [] })).toThrow(
			"Stored membership state cannot be loaded.",
		);
		expect(() => Membership.rehydrate({ id: "m-1", tenantId: "t-1", userId: "u-1", role: "CASHIER", status: "GONE", displayName: null, scopeRows: [] })).toThrow(
			"Stored membership state cannot be loaded.",
		);
	});

	it("renames a member and answers the previous name", () => {
		const member = cashier(["loc-1"]);

		expect(member.rename("Ada L.", NOW)).toBe("Ada");
		expect(member.displayName).toBe("Ada L.");
		expect(member.changes).toEqual([{ kind: "renamed", displayName: "Ada L." }]);
	});

	it("takes a member off one of their stores", () => {
		const member = cashier(["loc-1", "loc-2"]);

		expect(member.removeFromLocation("loc-1", false, "owner-1", NOW)).toBe(true);
		expect(member.scope.locationIds).toEqual(["loc-2"]);
		expect(member.changes).toEqual([{ kind: "removed_from_location", locationId: "loc-1", removedAt: NOW, removedByUserId: "owner-1" }]);
	});

	it("does nothing for a store the member does not work at", () => {
		expect(cashier(["loc-1"]).removeFromLocation("loc-9", false, "owner-1", NOW)).toBe(false);
	});

	it("keeps a member's last store unless leaving none is allowed", () => {
		expect((): void => {
			cashier(["loc-1"]).removeFromLocation("loc-1", false, "owner-1", NOW);
		}).toThrow(MemberLastStoreError);
		expect(cashier(["loc-1"]).removeFromLocation("loc-1", true, "owner-1", NOW)).toBe(true);
	});

	it("never takes an owner or an all-stores member off a single store", () => {
		expect((): void => {
			Membership.owner("m-1", "t-1", "u-1", NOW).removeFromLocation("loc-1", true, "owner-1", NOW);
		}).toThrow(OwnerProtectedError);
		expect((): void => {
			Membership.grant("m-2", "t-1", "u-2", "MANAGER", LocationScope.allLocations(), NOW).removeFromLocation("loc-1", true, "owner-1", NOW);
		}).toThrow(MemberCoversAllStoresError);
	});

	it("lets a member leave, but never the owner", () => {
		const member = cashier(["loc-1"]);
		member.leave(NOW);
		expect(member.changes).toEqual([{ kind: "left", leftAt: NOW }]);
		expect((): void => {
			Membership.owner("m-1", "t-1", "u-1", NOW).leave(NOW);
		}).toThrow(TenantOwnerCannotLeaveError);
	});
});
