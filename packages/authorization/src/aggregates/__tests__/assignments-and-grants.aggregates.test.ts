import { describe, expect, it } from "vitest";
import { z } from "zod";

import { epochMs, type EpochMs } from "@kit/core/contracts";

import {
	SupportAccessGrantAggregate,
	type NewSupportAccessGrant,
	type SupportAccessGrantState,
	type SupportGrantEvent,
	type SupportGrantModel,
} from "../support-access-grant.aggregate";
import { UserAuthorizationAggregate, type UserAuthorizationRules, type UserAuthorizationState } from "../user-authorization.aggregate";

const T0: EpochMs = epochMs(1_800_000_000_000);
const MINUTE = 60_000;

/** A refusal naming what it refused. */
class Refused extends Error {}

const RULES: UserAuthorizationRules = {
	maxRolesPerUser: 2,
	roleLimitExceeded: (max: number): Error => new Refused(`limit:${String(max)}`),
	roleAssignmentNotFound: (roleId: string, userId: string): Error => new Refused(`no-role:${roleId}:${userId}`),
	permissionOverrideNotFound: (userId: string, permissionId: string): Error => new Refused(`no-override:${userId}:${permissionId}`),
	allowDenyConflict: (count: number): Error => new Refused(`deny-conflict:${String(count)}`),
	corruptState: (userId: string): Error => new Refused(`corrupt:${userId}`),
};

/** A product's binding of the assignments aggregate. */
class TestAssignments extends UserAuthorizationAggregate {
	private constructor(state: UserAuthorizationState) {
		super(state, RULES);
	}

	/** Stored assignments. */
	public static rehydrate(state: UserAuthorizationState): TestAssignments {
		return new TestAssignments(UserAuthorizationAggregate.validState(state, RULES));
	}
}

const STATE: UserAuthorizationState = {
	userId: "u1",
	isSuperAdmin: false,
	roleIds: ["r1"],
	overrides: [
		{ id: "o-allow", permissionId: "p-allow", effect: "ALLOW", expiresAt: null },
		{ id: "o-deny", permissionId: "p-deny", effect: "DENY", expiresAt: T0 - MINUTE },
	],
};

describe("UserAuthorizationAggregate", () => {
	it("exposes the account, its roles and its overrides by effect", () => {
		const assignments = TestAssignments.rehydrate(STATE);

		expect(assignments.userId).toBe("u1");
		expect(assignments.account).toEqual({ userId: "u1", isSuperAdmin: false });
		expect(assignments.assignedRoleIds).toEqual(["r1"]);
		expect([assignments.hasRole("r1"), assignments.hasRole("r2")]).toEqual([true, false]);
		expect(assignments.overridesWithEffect("DENY").map((override) => override.permissionId)).toEqual(["p-deny"]);
	});

	it("assigns within the limit, attaches provisioning roles past it, and unassigns only assigned roles", () => {
		const assignments = TestAssignments.rehydrate(STATE);

		assignments.assignRole("r2", "admin");
		expect(() => {
			assignments.assignRole("r3", "admin");
		}).toThrow("limit:2");
		assignments.attachProvisioningRole("r-default", "system");
		assignments.unassignRole("r2");
		expect(() => {
			assignments.unassignRole("r9");
		}).toThrow("no-role:r9:u1");
		expect(assignments.pullChanges().map((change) => change.kind)).toEqual(["role_assigned", "role_assigned", "role_unassigned"]);
	});

	it("syncs roles within the limit and reports what was added and removed", () => {
		const assignments = TestAssignments.rehydrate(STATE);

		expect(assignments.syncRoles(["r2", "r2", "r3"], "admin")).toEqual({ added: ["r2", "r3"], removed: ["r1"] });
		expect(() => assignments.syncRoles(["a", "b", "c"], "admin")).toThrow("limit:2");
		expect(() => {
			UserAuthorizationAggregate.checkRoleLimit(3, RULES);
		}).toThrow("limit:2");
	});

	it("grants, re-grants keeping the row and expiry, and revokes only existing overrides", () => {
		const assignments = TestAssignments.rehydrate(STATE);

		assignments.grantPermission({ permissionId: "p-new", effect: "ALLOW", expiresAt: undefined }, "admin");
		assignments.grantPermission({ permissionId: "p-allow", effect: "DENY", expiresAt: undefined }, "admin");
		assignments.grantPermission({ permissionId: "p-deny", effect: "DENY", expiresAt: epochMs(T0 + MINUTE) }, "admin");
		expect(assignments.overridesWithEffect("DENY")).toEqual([
			{ id: "o-allow", permissionId: "p-allow", effect: "DENY", expiresAt: null },
			{ id: "o-deny", permissionId: "p-deny", effect: "DENY", expiresAt: T0 + MINUTE },
		]);
		expect(assignments.overridesWithEffect("ALLOW")).toEqual([{ id: null, permissionId: "p-new", effect: "ALLOW", expiresAt: null }]);
		assignments.revokePermission("p-new");
		expect(() => {
			assignments.revokePermission("p-new");
		}).toThrow("no-override:u1:p-new");
	});

	it("syncs ALLOW grants without touching DENYs, refusing a DENY it would turn into an ALLOW", () => {
		const assignments = TestAssignments.rehydrate(STATE);

		expect(() => assignments.syncAllowGrants(["p-deny"], "admin")).toThrow("deny-conflict:1");
		expect(assignments.syncAllowGrants(["p-x", "p-x"], "admin")).toEqual(["p-allow"]);
		expect(assignments.syncAllowGrants(["p-x"], "admin")).toEqual([]);
		expect(assignments.overridesWithEffect("ALLOW")).toEqual([{ id: null, permissionId: "p-x", effect: "ALLOW", expiresAt: null }]);
		expect(assignments.overridesWithEffect("DENY")).toHaveLength(1);
	});

	it("retires persisted overrides that expired, once, and leaves the rest", () => {
		const assignments = TestAssignments.rehydrate(STATE);
		assignments.grantPermission({ permissionId: "p-unsaved", effect: "ALLOW", expiresAt: epochMs(T0 - MINUTE) }, "admin");
		assignments.pullChanges();

		expect(assignments.expireOverrides(T0)).toEqual([{ id: "o-deny", permissionId: "p-deny", effect: "DENY", expiresAt: T0 - MINUTE }]);
		expect(assignments.expireOverrides(T0)).toEqual([]);
		expect(assignments.pullChanges()).toEqual([{ kind: "overrides_expired", overrideIds: ["o-deny"], expiredAt: T0 }]);
	});

	it("refuses corrupt stored state", () => {
		expect(() => TestAssignments.rehydrate({ ...STATE, userId: "" })).toThrow("corrupt:");
	});
});

type Status = "PENDING" | "ACTIVE" | "REVOKED" | "EXPIRED";
type Mode = "READ_ONLY" | "FULL";

/** pending → active (approve); pending/active → revoked (revoke) or expired (expire). */
const MOVES: Readonly<Record<SupportGrantEvent, { readonly from: readonly Status[]; readonly to: Status }>> = {
	approve: { from: ["PENDING"], to: "ACTIVE" },
	revoke: { from: ["PENDING", "ACTIVE"], to: "REVOKED" },
	expire: { from: ["PENDING", "ACTIVE"], to: "EXPIRED" },
};

const GRANT_MODEL: SupportGrantModel<Status, Mode> = {
	statusSchema: z.enum(["PENDING", "ACTIVE", "REVOKED", "EXPIRED"]),
	modeSchema: z.enum(["READ_ONLY", "FULL"]),
	requestedStatus: "PENDING",
	can: (event: SupportGrantEvent, status: Status): boolean => MOVES[event].from.includes(status),
	targetOf: (event: SupportGrantEvent): Status => MOVES[event].to,
	notPending: (): Error => new Refused("not-pending"),
	notRevocable: (): Error => new Refused("not-revocable"),
	corruptState: (id: string): Error => new Refused(`corrupt:${id}`),
};

/** A product's binding of the grant aggregate. */
class TestGrant extends SupportAccessGrantAggregate<Status, Mode> {
	private constructor(state: SupportAccessGrantState<Status, Mode>) {
		super(state, GRANT_MODEL);
	}

	/** A requested grant. */
	public static request(grant: NewSupportAccessGrant<Mode>, now: EpochMs): TestGrant {
		return new TestGrant(SupportAccessGrantAggregate.requestedState(grant, GRANT_MODEL, now));
	}

	/** A stored grant. */
	public static rehydrate(state: SupportAccessGrantState<Status, Mode>): TestGrant {
		return new TestGrant(SupportAccessGrantAggregate.validState(state, GRANT_MODEL));
	}
}

const REQUEST: NewSupportAccessGrant<Mode> = {
	id: "g1",
	tenantId: "t1",
	supportUserId: "support",
	mode: "READ_ONLY",
	reason: "Ticket 42",
	ticketRef: "T-42",
	durationMinutes: 30,
};

describe("SupportAccessGrantAggregate", () => {
	it("starts pending with its expiry, tenant and loaded status", () => {
		const grant = TestGrant.request(REQUEST, T0);

		expect([grant.id, grant.tenantId, grant.concurrencyToken]).toEqual(["g1", "t1", "PENDING"]);
		expect(grant.snapshot()).toMatchObject({ status: "PENDING", expiresAt: T0 + 30 * MINUTE, tenantApprovedById: null, revokedAt: null });
	});

	it("is approved by another user while pending and unexpired, and refused otherwise", () => {
		expect(() => {
			TestGrant.request(REQUEST, T0).approve("support", T0);
		}).toThrow("not-pending");
		expect(() => {
			TestGrant.request(REQUEST, T0).approve("owner", epochMs(T0 + 30 * MINUTE));
		}).toThrow("not-pending");
		const grant = TestGrant.request(REQUEST, T0);
		grant.approve("owner", T0);
		expect(grant.snapshot()).toMatchObject({ status: "ACTIVE", tenantApprovedById: "owner" });
		expect(() => {
			grant.approve("owner", T0);
		}).toThrow("not-pending");
	});

	it("expires only once its time ran out and while not terminal", () => {
		const grant = TestGrant.request(REQUEST, T0);

		expect(grant.expire(T0)).toBe(false);
		expect(grant.expire(epochMs(T0 + 30 * MINUTE))).toBe(true);
		expect(grant.snapshot().status).toBe("EXPIRED");
		expect(grant.expire(epochMs(T0 + 60 * MINUTE))).toBe(false);
	});

	it("revokes a live grant, never a terminal one, and refuses a corrupt row", () => {
		const grant = TestGrant.rehydrate({ ...TestGrant.request(REQUEST, T0).snapshot(), status: "ACTIVE" });

		expect(grant.concurrencyToken).toBe("ACTIVE");
		grant.revoke(T0);
		expect(grant.snapshot()).toMatchObject({ status: "REVOKED", revokedAt: T0 });
		expect(() => {
			grant.revoke(T0);
		}).toThrow("not-revocable");
		expect(() => TestGrant.rehydrate({ ...grant.snapshot(), reason: "" })).toThrow("corrupt:g1");
	});
});
