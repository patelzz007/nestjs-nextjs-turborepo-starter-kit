import { epochMs, type EpochMs, type PermissionPair, type ShareableResource, type ShareLevel } from "@workspace/shared";
import { beforeEach, describe, expect, it } from "vitest";

import { RecordingPrisma } from "../../../../../../e2e/support/recording-prisma";
import { NotFoundError } from "../../../../../platform/application/errors/app-error";
import type { Clock } from "../../../../../platform/application/clock.port";
import type { TenantMemberRow } from "../../../application/ports/tenant-access-store.port";
import { StoreScope } from "../../../domain/access/store-scope";
import { PrismaAccessFactsReader } from "../prisma-access-facts.reader";
import { PrismaRecordOwnership } from "../prisma-record-ownership";
import { PrismaTenantAccessStore, PrismaTenantAccessUnit } from "../prisma-tenant-access.store";
import { TenantRoleCopies, TenantRoleMissingError } from "../tenant-role-copies";

const NOW = epochMs(1_800_000_000_000);
const LATER = epochMs(1_800_000_060_000);
const TENANT = "33333333-3333-4333-8333-333333333333";
const USER = "11111111-1111-4111-8111-111111111111";
const ADMIN = "22222222-2222-4222-8222-222222222222";
const CLOCK: Clock = { now: (): EpochMs => NOW };

const READ_REWARD: PermissionPair = { action: "READ", resource: "REWARD" };
const ROLE_ROW = { id: "role-1", name: "Barista", templateKey: null, rolePermissions: [{ permission: READ_REWARD }], _count: { memberships: 2 } };
const ROLE_RESPONSE = { id: "role-1", name: "Barista", templateKey: null, permissions: [READ_REWARD], holderCount: 2 };
const MEMBER_ROW = { id: "m-1", userId: USER, roleId: "role-1", user: { fullName: "Ann", email: "ann@acme.test" }, tenantRole: { name: "Barista", templateKey: null } };
const MEMBER: TenantMemberRow = { id: "m-1", userId: USER, fullName: "Ann", email: "ann@acme.test", roleId: "role-1", templateKey: null };
const GRANT_ROW = {
	id: "g-1",
	userId: USER,
	locationId: null,
	expiresAt: BigInt(LATER),
	assignedBy: ADMIN,
	grantedVia: "direct",
	assignedAt: BigInt(NOW),
	permission: READ_REWARD,
};
const GRANT = { id: "g-1", membershipId: "m-1", permission: READ_REWARD, locationId: null, expiresAt: LATER, grantedBy: ADMIN, grantedVia: "direct", grantedAt: NOW };
const SHARE_ROW = {
	id: "s-1",
	resourceType: "REWARD",
	resourceId: "reward-1",
	membershipId: "m-1",
	level: "EDIT",
	expiresAt: null,
	assignedBy: ADMIN,
	createdAt: BigInt(NOW),
};
const SHARE = { id: "s-1", resource: "REWARD", resourceId: "reward-1", membershipId: "m-1", level: "EDIT", expiresAt: null, sharedBy: ADMIN, sharedAt: NOW };

describe("PrismaTenantAccessStore", () => {
	const prisma = new RecordingPrisma();
	const store = new PrismaTenantAccessStore(prisma.transactions(), CLOCK);

	beforeEach(() => {
		prisma.reset();
	});

	it("resolves a route key by slug, or by id when it is a uuid", async () => {
		prisma.answer("tenant.findFirst", { id: TENANT }, null);

		await expect(store.tenantIdBySlug("brew")).resolves.toBe(TENANT);
		await expect(store.tenantIdBySlug(TENANT)).resolves.toBeNull();
		expect(prisma.argsOf("tenant.findFirst")).toMatchObject([{ where: { slug: "brew", isDeleted: false } }, { where: { id: TENANT, isDeleted: false } }]);
	});

	it("runs the work on one unit of the tenant", async () => {
		prisma.answer("membership.count", 2);

		await expect(store.run(TENANT, ADMIN, async (unit) => unit.ownerCount())).resolves.toBe(2);
		expect(prisma.argsOf("membership.count")).toMatchObject([{ where: { tenantId: TENANT, status: "ACTIVE", tenantRole: { templateKey: "OWNER" } } }]);
	});
});

describe("PrismaTenantAccessUnit", () => {
	const prisma = new RecordingPrisma();
	const unit = new PrismaTenantAccessUnit(prisma.client, TENANT, ADMIN, BigInt(NOW));

	beforeEach(() => {
		prisma.reset();
	});

	describe("roles", () => {
		it("lists and reads the tenant's roles", async () => {
			prisma.answer("role.findMany", [ROLE_ROW]).answer("role.findFirst", ROLE_ROW, null);

			await expect(unit.roles()).resolves.toEqual([ROLE_RESPONSE]);
			await expect(unit.role("role-1")).resolves.toEqual(ROLE_RESPONSE);
			await expect(unit.role("role-1")).resolves.toBeNull();
		});

		it("creates a role with its permissions, and one with none", async () => {
			prisma
				.answer("role.create", { id: "role-1" })
				.answer("permission.findMany", [{ id: "p-1" }])
				.answer("role.findFirst", ROLE_ROW);

			await expect(unit.createRole("Barista", [READ_REWARD])).resolves.toEqual(ROLE_RESPONSE);
			await expect(unit.createRole("Empty", [])).resolves.toEqual(ROLE_RESPONSE);

			expect(prisma.callsTo("permission.findMany")).toHaveLength(1);
			expect(prisma.argsOf("rolePermission.createMany")).toEqual([{ data: [{ roleId: "role-1", permissionId: "p-1", assignedBy: ADMIN }] }]);
		});

		it("renames a role and replaces its permissions only when asked", async () => {
			prisma.answer("role.findFirst", ROLE_ROW);

			await unit.updateRole("role-1", { name: "Lead", permissions: [] });
			await unit.updateRole("role-1", {});

			expect(prisma.argsOf("role.update")).toEqual([
				{ where: { id: "role-1" }, data: { name: "Lead", updatedAt: BigInt(NOW), updatedBy: ADMIN } },
				{ where: { id: "role-1" }, data: { updatedAt: BigInt(NOW), updatedBy: ADMIN } },
			]);
			expect(prisma.callsTo("rolePermission.findMany")).toHaveLength(1);
		});

		it("deletes a role with its permissions", async () => {
			prisma.answer("rolePermission.findMany", [{ id: "rp-1", permissionId: "p-1", isDeleted: false }]);

			await unit.deleteRole("role-1");

			expect(prisma.argsOf("rolePermission.updateMany")).toMatchObject([{ where: { id: { in: ["rp-1"] } }, data: { isDeleted: true } }]);
			expect(prisma.argsOf("role.update")).toMatchObject([{ data: { isDeleted: true, deletedBy: ADMIN } }]);
		});

		it("resets a role to its template, failing without one", async () => {
			prisma.answer("role.findFirst", { rolePermissions: [{ permissionId: "p-1" }] }, ROLE_ROW);

			await expect(unit.resetRole("role-1", "MANAGER")).resolves.toEqual(ROLE_RESPONSE);
			prisma.answer("role.findFirst", null);
			await expect(unit.resetRole("role-1", "MANAGER")).rejects.toBeInstanceOf(TenantRoleMissingError);
		});

		it("lists a role's holders", async () => {
			prisma.answer("membership.findMany", [MEMBER_ROW]);

			await expect(unit.holders("role-1")).resolves.toEqual([MEMBER]);
		});
	});

	describe("members", () => {
		it("reads a member by membership or by user", async () => {
			prisma.answer("membership.findFirst", MEMBER_ROW, null);

			await expect(unit.member("m-1")).resolves.toEqual(MEMBER);
			await expect(unit.memberByUser(USER)).resolves.toBeNull();
			expect(prisma.argsOf("membership.findFirst")).toMatchObject([{ where: { id: "m-1", tenantId: TENANT } }, { where: { userId: USER, status: "ACTIVE" } }]);
		});

		it("reads a member's access with its stores", async () => {
			prisma.answer("membership.findFirst", { ...MEMBER_ROW, locationScopes: [{ scopeType: "SELECTED", locationId: "store-1" }] }, null);

			await expect(unit.memberAccess("m-1")).resolves.toEqual({
				membershipId: "m-1",
				userId: USER,
				fullName: "Ann",
				email: "ann@acme.test",
				roleId: "role-1",
				roleName: "Barista",
				templateKey: null,
				locationScopeType: "SELECTED",
				locationIds: ["store-1"],
			});
			await expect(unit.memberAccess("m-1")).resolves.toBeNull();
		});

		it("sets a member's role, a custom role mirroring the least template", async () => {
			await unit.setMemberRole("m-1", "role-1", null);
			await unit.setMemberRole("m-1", "role-2", "OWNER");

			expect(prisma.argsOf("membership.update")).toMatchObject([{ data: { roleId: "role-1", role: "CASHIER" } }, { data: { roleId: "role-2", role: "OWNER" } }]);
		});

		it("removes a member with their shares and grants", async () => {
			prisma.answer("membership.update", { userId: USER });

			await unit.removeMember("m-1");

			expect(prisma.argsOf("resourceAcl.updateMany")).toMatchObject([{ where: { membershipId: "m-1" }, data: { isDeleted: true } }]);
			expect(prisma.argsOf("userPermission.updateMany")).toMatchObject([{ where: { userId: USER, tenantId: TENANT }, data: { isDeleted: true } }]);
		});
	});

	describe("grants", () => {
		it("lists a member's grants in force, and none for a missing member", async () => {
			prisma.answer("membership.findFirst", null, MEMBER_ROW).answer("userPermission.findMany", [GRANT_ROW, { ...GRANT_ROW, id: "g-2", expiresAt: null }]);

			await expect(unit.grants("m-1")).resolves.toEqual([]);
			await expect(unit.grants("m-1")).resolves.toEqual([GRANT, { ...GRANT, id: "g-2", expiresAt: null }]);
			expect(prisma.argsOf("userPermission.findMany")).toMatchObject([{ where: { OR: [{ expiresAt: null }, { expiresAt: { gt: BigInt(NOW) } }] } }]);
		});

		it("reads one grant with its member", async () => {
			prisma.answer("userPermission.findFirst", null, GRANT_ROW).answer("membership.findFirst", null, { id: "m-1" });

			await expect(unit.grant("g-1")).resolves.toBeNull();
			await expect(unit.grant("g-1")).resolves.toBeNull();
			await expect(unit.grant("g-1")).resolves.toEqual(GRANT);
		});

		it("creates a grant, refusing an unknown permission or store", async () => {
			const grant = { permission: READ_REWARD, locationId: "store-1", expiresAt: LATER, grantedVia: "direct" };
			prisma.answer("permission.findFirst", null, { id: "p-1" }).answer("location.count", 0, 1).answer("userPermission.create", GRANT_ROW);

			await expect(unit.createGrant(MEMBER, grant)).rejects.toBeInstanceOf(NotFoundError);
			await expect(unit.createGrant(MEMBER, grant)).rejects.toThrow("The store for this grant was not found");
			await expect(unit.createGrant(MEMBER, grant)).resolves.toEqual(GRANT);
			await expect(unit.createGrant(MEMBER, { ...grant, locationId: null, expiresAt: null })).resolves.toEqual(GRANT);

			expect(prisma.argsOf("userPermission.create")).toMatchObject([
				{ data: { locationId: "store-1", expiresAt: BigInt(LATER), assignedAt: BigInt(NOW) } },
				{ data: { locationId: null, expiresAt: null } },
			]);
		});

		it("revokes a grant", async () => {
			await unit.revokeGrant("g-1");

			expect(prisma.argsOf("userPermission.update")).toEqual([
				{ where: { id: "g-1" }, data: { isDeleted: true, deletedAt: BigInt(NOW), deletedBy: ADMIN, updatedAt: BigInt(NOW) } },
			]);
		});
	});

	describe("shares", () => {
		it("lists shares, dropping rows that are not shares of a shareable record", async () => {
			prisma.answer("resourceAcl.findMany", [
				SHARE_ROW,
				{ ...SHARE_ROW, resourceType: "USER" },
				{ ...SHARE_ROW, membershipId: null },
				{ ...SHARE_ROW, level: null },
				{ ...SHARE_ROW, resourceId: null },
				{ ...SHARE_ROW, id: "s-2", expiresAt: BigInt(LATER) },
			]);

			await expect(unit.shares()).resolves.toEqual([SHARE, { ...SHARE, id: "s-2", expiresAt: LATER }]);
		});

		it("reads one share", async () => {
			prisma.answer("resourceAcl.findFirst", null, SHARE_ROW, { ...SHARE_ROW, level: null });

			await expect(unit.share("s-1")).resolves.toBeNull();
			await expect(unit.share("s-1")).resolves.toEqual(SHARE);
			await expect(unit.share("s-1")).resolves.toBeNull();
		});

		it("reads a reward's stores", async () => {
			prisma.answer(
				"reward.findFirst",
				null,
				{ locationScopeType: "ALL_LOCATIONS", locationScopes: [] },
				{ locationScopeType: "SELECTED", locationScopes: [{ locationId: "store-1" }] },
			);

			await expect(unit.recordStores("REWARD", "reward-1")).resolves.toBeNull();
			await expect(unit.recordStores("REWARD", "reward-1")).resolves.toEqual({ locationIds: [] });
			await expect(unit.recordStores("REWARD", "reward-1")).resolves.toEqual({ locationIds: ["store-1"] });
		});

		it("creates and deletes a share", async () => {
			prisma.answer("resourceAcl.create", SHARE_ROW);
			const resource: ShareableResource = "REWARD";
			const level: ShareLevel = "EDIT";
			const share = { resource, resourceId: "reward-1", membershipId: "m-1", level, expiresAt: null };

			await expect(unit.createShare(share)).resolves.toEqual(SHARE);
			await expect(unit.createShare({ ...share, expiresAt: LATER })).resolves.toEqual(SHARE);
			await unit.deleteShare("s-1");

			expect(prisma.argsOf("resourceAcl.create")).toMatchObject([{ data: { expiresAt: null, subjectType: "MEMBERSHIP" } }, { data: { expiresAt: BigInt(LATER) } }]);
			expect(prisma.argsOf("resourceAcl.update")).toMatchObject([{ where: { id: "s-1" }, data: { isDeleted: true } }]);
		});
	});

	it("audits an operation, with its metadata when given", async () => {
		await unit.audit({ action: "role.create", resourceType: "ROLE", resourceId: "role-1" });
		await unit.audit({ action: "role.update", resourceType: "ROLE", resourceId: "role-1", metadata: { name: "Lead" } });

		expect(prisma.argsOf("tenantAuditLog.create")).toEqual([
			{ data: { tenantId: TENANT, actorUserId: ADMIN, action: "role.create", resourceType: "ROLE", resourceId: "role-1", decision: "ALLOW" } },
			{ data: { tenantId: TENANT, actorUserId: ADMIN, action: "role.update", resourceType: "ROLE", resourceId: "role-1", decision: "ALLOW", metadata: { name: "Lead" } } },
		]);
	});
});

describe("TenantRoleCopies", () => {
	const prisma = new RecordingPrisma();
	const copies = new TenantRoleCopies(prisma.client);

	beforeEach(() => {
		prisma.reset();
	});

	it("copies each template the tenant lacks", async () => {
		prisma
			.answer(
				"role.findMany",
				[
					{ templateKey: null, rolePermissions: [] },
					{ templateKey: "OWNER", rolePermissions: [] },
					{ name: "Manager", description: "Runs a store", templateKey: "MANAGER", rolePermissions: [{ permissionId: "p-1" }] },
				],
				[{ templateKey: "OWNER" }],
			)
			.answer("role.create", { id: "copy" });

		await copies.provision(TENANT, ADMIN);

		expect(prisma.argsOf("role.create")).toEqual([
			{ data: { name: "Manager", description: "Runs a store", kind: "TENANT", tenantId: TENANT, templateKey: "MANAGER", isSystem: false, createdBy: ADMIN } },
		]);
		expect(prisma.argsOf("rolePermission.createMany")).toEqual([{ data: [{ roleId: "copy", permissionId: "p-1", assignedBy: ADMIN }] }]);
	});

	it("finds the tenant's copy of a template, failing without one", async () => {
		prisma.answer("role.findFirst", { id: "copy" }, null);

		await expect(copies.roleIdFor(TENANT, "OWNER")).resolves.toBe("copy");
		await expect(copies.roleIdFor(TENANT, "OWNER")).rejects.toThrow(`Tenant ${TENANT} has no OWNER role`);
	});

	it("sets a role's permissions: retiring, reviving and adding only what changes", async () => {
		prisma.answer("rolePermission.findMany", [
			{ id: "retire", permissionId: "p-1", isDeleted: false },
			{ id: "revive", permissionId: "p-2", isDeleted: true },
			{ id: "stay-retired", permissionId: "p-4", isDeleted: true },
			{ id: "keep", permissionId: "p-5", isDeleted: false },
		]);

		await copies.setPermissions("role-1", ["p-2", "p-3", "p-5"], ADMIN, BigInt(NOW));

		expect(prisma.argsOf("rolePermission.updateMany")).toMatchObject([{ where: { id: { in: ["retire"] } } }, { where: { id: { in: ["revive"] } } }]);
		expect(prisma.argsOf("rolePermission.createMany")).toEqual([{ data: [{ roleId: "role-1", permissionId: "p-3", assignedBy: ADMIN }] }]);
	});
});

describe("PrismaAccessFactsReader", () => {
	const prisma = new RecordingPrisma();
	const reader = new PrismaAccessFactsReader(prisma.transactions(), CLOCK);
	const role = { isDeleted: false, isActive: true, kind: "TENANT", tenantId: TENANT, rolePermissions: [{ permission: READ_REWARD }] };
	const membership = { id: "m-1", tenantRole: role, locationScopes: [{ scopeType: "ALL_LOCATIONS", locationId: null }] };

	beforeEach(() => {
		prisma.reset();
	});

	it("reads a platform user's roles and grants", async () => {
		prisma.answer("userRole.findMany", [{ role: { rolePermissions: [{ permission: READ_REWARD }] } }]).answer("userPermission.findMany", [
			{ permission: READ_REWARD, locationId: null, expiresAt: null },
			{ permission: READ_REWARD, locationId: null, expiresAt: BigInt(LATER) },
		]);

		await expect(reader.read(USER, undefined)).resolves.toEqual({
			rolePermissions: [READ_REWARD],
			stores: StoreScope.of([]),
			grants: [
				{ permission: READ_REWARD, locationId: null, expiresAt: null },
				{ permission: READ_REWARD, locationId: null, expiresAt: LATER },
			],
			shares: [],
		});
	});

	it("reads nothing for a non-member, and platform standing for one with support access", async () => {
		prisma.answer("supportAccessGrant.findFirst", null, { id: "support-1" });

		await expect(reader.read(USER, TENANT)).resolves.toBeNull();
		await expect(reader.read(USER, TENANT)).resolves.toMatchObject({ shares: [] });
		expect(prisma.argsOf("supportAccessGrant.findFirst")).toMatchObject([{ where: { supportUserId: USER, tenantId: TENANT, expiresAt: { gt: BigInt(NOW) } } }, {}]);
	});

	it("reads a member's role, stores, grants and shares", async () => {
		prisma.answer("membership.findFirst", membership).answer("resourceAcl.findMany", [
			{ resourceType: "REWARD", resourceId: "reward-1", level: "EDIT", expiresAt: null },
			{ resourceType: "NOPE", resourceId: "reward-1", level: "EDIT", expiresAt: null },
			{ resourceType: "REWARD", resourceId: "reward-1", level: null, expiresAt: null },
			{ resourceType: "REWARD", resourceId: null, level: "EDIT", expiresAt: null },
		]);

		await expect(reader.read(USER, TENANT)).resolves.toEqual({
			rolePermissions: [READ_REWARD],
			stores: StoreScope.all(),
			grants: [],
			shares: [{ resource: "REWARD", resourceId: "reward-1", level: "EDIT", expiresAt: null }],
		});
	});

	it("drops a role that does not apply, and limits a member to their selected stores", async () => {
		const selected = [
			{ scopeType: "SELECTED", locationId: "store-1" },
			{ scopeType: "SELECTED", locationId: null },
		];
		prisma.answer(
			"membership.findFirst",
			{ ...membership, tenantRole: { ...role, isDeleted: true }, locationScopes: selected },
			{ ...membership, tenantRole: { ...role, isActive: false } },
			{ ...membership, tenantRole: { ...role, kind: "TEMPLATE" } },
			{ ...membership, tenantRole: { ...role, tenantId: "other" } },
		);

		await expect(reader.read(USER, TENANT)).resolves.toMatchObject({ rolePermissions: [], stores: StoreScope.of(["store-1"]) });
		await expect(reader.read(USER, TENANT)).resolves.toMatchObject({ rolePermissions: [] });
		await expect(reader.read(USER, TENANT)).resolves.toMatchObject({ rolePermissions: [] });
		await expect(reader.read(USER, TENANT)).resolves.toMatchObject({ rolePermissions: [] });
	});
});

describe("PrismaRecordOwnership", () => {
	const prisma = new RecordingPrisma();
	const ownership = new PrismaRecordOwnership(prisma.transactions());

	beforeEach(() => {
		prisma.reset();
	});

	it("reads the owner of an account, a profile and a claim", async () => {
		prisma.answer("user.findFirst", { id: USER }, null).answer("rewardClaim.findFirst", { userId: USER }, null);

		await expect(ownership.ownerOf("USER", USER)).resolves.toBe(USER);
		await expect(ownership.ownerOf("PROFILE", USER)).resolves.toBeNull();
		await expect(ownership.ownerOf("CLAIM", "claim-1")).resolves.toBe(USER);
		await expect(ownership.ownerOf("CLAIM", "claim-1")).resolves.toBeNull();
	});

	it("answers no owner for a record type without one, reading nothing", async () => {
		await expect(ownership.ownerOf("REWARD", "reward-1")).resolves.toBeNull();
		expect(prisma.operations()).toEqual([]);
	});
});
