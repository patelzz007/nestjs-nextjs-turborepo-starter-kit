import { describe, expect, it } from "vitest";
import { z } from "zod";

import { epochMs, type EpochMs } from "@kit/core/contracts";

import { PermissionAggregate, type NewPermission, type PermissionModel, type PermissionState } from "../permission.aggregate";
import { RoleAggregate, type NewRole, type RoleErrors, type RoleState } from "../role.aggregate";

const T0: EpochMs = epochMs(1_800_000_000_000);
const T1: EpochMs = epochMs(1_800_000_000_500);

/** A refusal naming what it refused. */
class Refused extends Error {}

const ROLE_ERRORS: RoleErrors = {
	systemRoleImmutable: (name: string): Error => new Refused(`system:${name}`),
	deletedRoleNotFound: (id: string): Error => new Refused(`not-deleted:${id}`),
	corruptState: (id: string): Error => new Refused(`corrupt:${id}`),
};

/** A product's binding of the role aggregate. */
class TestRole extends RoleAggregate {
	private constructor(state: RoleState, created: boolean) {
		super(state, ROLE_ERRORS, created);
	}

	/** A new role. */
	public static create(role: NewRole, now: EpochMs): TestRole {
		return new TestRole(RoleAggregate.initialState(role, now), true);
	}

	/** A stored role. */
	public static rehydrate(state: RoleState): TestRole {
		return new TestRole(RoleAggregate.validState(state, ROLE_ERRORS), false);
	}
}

const SYSTEM_ROLE: RoleState = {
	id: "r-sys",
	name: "System",
	description: null,
	isActive: true,
	isSystem: true,
	isDeleted: false,
	deletedAt: null,
	createdAt: T0,
	updatedAt: T0,
};

describe("RoleAggregate", () => {
	it("creates an active, non-system role and records its creation once", () => {
		const role = TestRole.create({ id: "r1", name: "Editors", description: null }, T0);

		expect([role.id, role.name, role.isDeleted]).toEqual(["r1", "Editors", false]);
		expect(role.snapshot()).toMatchObject({ isActive: true, isSystem: false, createdAt: T0 });
		expect(role.pullChanges()).toEqual([{ kind: "created" }]);
		expect(role.pullChanges()).toEqual([]);
	});

	it("revises only the given fields, names a rename, and keeps the name rules", () => {
		const role = TestRole.rehydrate({ ...SYSTEM_ROLE, id: "r1", name: "Editors", isSystem: false });

		expect(role.newNameIn({ name: "Writers" })).toBe("Writers");
		expect(role.newNameIn({ name: "Editors" })).toBeNull();
		expect(role.newNameIn({})).toBeNull();
		role.revise({ name: "Writers", description: "They write", isActive: false }, T1);
		role.revise({}, T1);
		expect(role.snapshot()).toMatchObject({ name: "Writers", description: "They write", isActive: false, updatedAt: T1 });
		expect(() => {
			role.revise({ name: "" }, T1);
		}).toThrow(z.ZodError);
		expect(role.pullChanges().map((change) => change.kind)).toEqual(["revised", "revised"]);
	});

	it("soft-deletes, restores live and active, and refuses restoring a role that isn't deleted", () => {
		const role = TestRole.rehydrate({ ...SYSTEM_ROLE, id: "r1", isSystem: false, isActive: false });

		expect(() => {
			role.restore(T1);
		}).toThrow("not-deleted:r1");
		role.remove(T1);
		expect(role.snapshot()).toMatchObject({ isDeleted: true, deletedAt: T1 });
		role.restore(T1);
		expect(role.snapshot()).toMatchObject({ isDeleted: false, deletedAt: null, isActive: true });
		expect(role.pullChanges().map((change) => change.kind)).toEqual(["removed", "restored"]);
	});

	it("syncs a de-duplicated permission set", () => {
		const role = TestRole.rehydrate({ ...SYSTEM_ROLE, id: "r1", isSystem: false });
		role.syncPermissions(["p1", "p2", "p1"], "admin", T1);

		expect(role.pullChanges()).toEqual([{ kind: "permissions_synced", permissionIds: ["p1", "p2"], assignedBy: "admin" }]);
	});

	it("refuses every change to a system role, and a corrupt stored row", () => {
		const role = TestRole.rehydrate(SYSTEM_ROLE);

		expect(() => {
			role.revise({ name: "x" }, T1);
		}).toThrow("system:System");
		expect(() => {
			role.remove(T1);
		}).toThrow("system:System");
		expect(() => {
			role.syncPermissions([], "admin", T1);
		}).toThrow("system:System");
		expect(() => TestRole.rehydrate({ ...SYSTEM_ROLE, name: "" })).toThrow("corrupt:r-sys");
	});
});

type Action = "READ" | "UPDATE";
type Resource = "DOC";
type Scope = "GLOBAL" | "OWN";

const PERMISSION_MODEL: PermissionModel<Action, Resource, Scope> = {
	actionSchema: z.enum(["READ", "UPDATE"]),
	resourceSchema: z.enum(["DOC"]),
	scopeSchema: z.enum(["GLOBAL", "OWN"]),
	createdScope: "GLOBAL",
	systemPermissionImmutable: (key: string): Error => new Refused(`system:${key}`),
	deletedPermissionNotFound: (id: string): Error => new Refused(`not-deleted:${id}`),
	corruptState: (id: string): Error => new Refused(`corrupt:${id}`),
};

/** A product's binding of the permission aggregate. */
class TestPermission extends PermissionAggregate<Action, Resource, Scope> {
	private constructor(state: PermissionState<Action, Resource, Scope>, created: boolean) {
		super(state, PERMISSION_MODEL, created);
	}

	/** A new permission. */
	public static create(permission: NewPermission<Action, Resource>, now: EpochMs): TestPermission {
		return new TestPermission(PermissionAggregate.initialState(permission, PERMISSION_MODEL, now), true);
	}

	/** A stored permission. */
	public static rehydrate(state: PermissionState<Action, Resource, Scope>): TestPermission {
		return new TestPermission(PermissionAggregate.validState(state, PERMISSION_MODEL), false);
	}
}

describe("PermissionAggregate", () => {
	it("creates a non-system permission in the created scope, keyed ACTION:RESOURCE", () => {
		const permission = TestPermission.create({ id: "p1", action: "READ", resource: "DOC", description: null, group: "Docs" }, T0);

		expect([permission.id, permission.key, permission.isDeleted]).toEqual(["p1", "READ:DOC", false]);
		expect(permission.pair).toEqual({ action: "READ", resource: "DOC" });
		expect(permission.snapshot()).toMatchObject({ scope: "GLOBAL", isSystem: false });
		expect(permission.pullChanges()).toEqual([{ kind: "created" }]);
	});

	it("revises metadata, soft-deletes and restores, and refuses restoring a live one", () => {
		const permission = TestPermission.create({ id: "p1", action: "UPDATE", resource: "DOC", description: null, group: null }, T0);
		permission.pullChanges();

		permission.revise({ description: "Edit docs", group: "Docs" }, T1);
		permission.revise({}, T1);
		expect(() => {
			permission.restore(T1);
		}).toThrow("not-deleted:p1");
		permission.remove(T1);
		permission.restore(T1);
		expect(permission.snapshot()).toMatchObject({ description: "Edit docs", group: "Docs", isDeleted: false });
		expect(permission.pullChanges().map((change) => change.kind)).toEqual(["revised", "revised", "removed", "restored"]);
	});

	it("refuses changes to a system permission and a corrupt stored row", () => {
		const state: PermissionState<Action, Resource, Scope> = {
			id: "p-sys",
			action: "READ",
			resource: "DOC",
			scope: "OWN",
			description: null,
			group: null,
			isSystem: true,
			isDeleted: false,
			deletedAt: null,
			createdAt: T0,
			updatedAt: T0,
		};
		const permission = TestPermission.rehydrate(state);

		expect(() => {
			permission.revise({ group: "x" }, T1);
		}).toThrow("system:READ:DOC");
		expect(() => {
			permission.remove(T1);
		}).toThrow("system:READ:DOC");
		expect(() => TestPermission.rehydrate({ ...state, createdAt: -1 })).toThrow("corrupt:p-sys");
	});
});
