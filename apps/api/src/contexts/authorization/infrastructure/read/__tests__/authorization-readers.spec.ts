import {
	epochMs,
	permissionListQuery,
	PermissionActionSchema,
	PermissionResourceSchema,
	roleListQuery,
	supportAccessGrantListQuery,
	auditLogListQuery,
} from "@workspace/shared";
import { beforeEach, describe, expect, it } from "vitest";

import { localAppCache } from "../../../../../../e2e/support/local-app-cache";
import { RecordingPrisma } from "../../../../../../e2e/support/recording-prisma";
import { createTestTypedConfig } from "../../../../../../e2e/support/test-api-env";
import { systemActor, type ActorContext } from "../../../../../platform/application/actor-context";
import { RequestContextService } from "../../../../../platform/infrastructure/context/request-context";
import { PrismaReadExecutor } from "../../../../../platform/infrastructure/unit-of-work/prisma-read-executor";
import { AuthorizationCacheService } from "../../cache/authorization-cache.service";
import { PrismaRbacGraphReader, PrismaRbacMutationLock } from "../../persistence/prisma-rbac-graph.reader";
import { AuthorizationCheckerService } from "../authorization-checker.service";
import { CapabilityCatalogReader } from "../capability-catalog.reader";
import { PermissionAuditLogReader, toAuditLogActor } from "../permission-audit-log.reader";
import { PrismaPermissionHoldersReader } from "../prisma-permission-holders.reader";
import { PrismaRbacCatalogReader } from "../prisma-rbac-catalog.reader";
import { PrismaRbacInspectionReadAdapter } from "../prisma-rbac-inspection.reader";
import { PrismaSupportAccessReadRepository } from "../prisma-support-access.read-repository";
import { RequestTenantAdapter } from "../request-tenant.adapter";

const NOW = epochMs(1_800_000_000_000);
const LATER = epochMs(1_800_000_060_000);
const TENANT = "33333333-3333-4333-8333-333333333333";
const USER = "11111111-1111-4111-8111-111111111111";
const ADMIN = "22222222-2222-4222-8222-222222222222";
const GRANT_ID = "44444444-4444-4444-8444-444444444444";
const REQUEST = { requestId: "req-1", ip: null, userAgent: null, deviceLabel: null, endpoint: null };
const ADMIN_ACTOR: ActorContext = {
	kind: "user",
	userId: ADMIN,
	sessionId: "session-1",
	tenantId: null,
	isSuperAdmin: false,
	accessScope: "tenant",
	impersonatorUserId: null,
	request: REQUEST,
};
const ANONYMOUS: ActorContext = { kind: "anonymous", tenantId: null, request: REQUEST };

const READ_USER = { id: "perm-read-user", action: "READ", resource: "USER", description: "Read users", group: "Users" };
const UPDATE_USER = { id: "perm-update-user", action: "UPDATE", resource: "USER", description: "Edit users", group: null };

describe("AuthorizationCheckerService", () => {
	const prisma = new RecordingPrisma();
	let cache: AuthorizationCacheService;
	let checker: AuthorizationCheckerService;

	beforeEach(() => {
		prisma.reset();
		cache = new AuthorizationCacheService(createTestTypedConfig(), localAppCache());
		checker = new AuthorizationCheckerService(cache, prisma.transactions());
	});

	function answerGrants(): void {
		prisma
			.answer("userRole.findMany", [{ role: { id: "role-1", name: "Admin", description: "Admins" } }])
			.answer("rolePermission.findMany", [
				{ roleId: "role-1", permission: READ_USER },
				{ roleId: "gone", permission: UPDATE_USER },
			])
			// The DENY override names a permission the user does not hold: nothing is dropped, and `READ:NOPE` (no capability) stays.
			.answer(
				"userPermission.findMany",
				[
					{ permission: UPDATE_USER, expiresAt: BigInt(LATER) },
					{ permission: { ...READ_USER, resource: "NOPE" }, expiresAt: null },
				],
				[{ permission: { action: "DELETE", resource: "USER" } }],
			);
	}

	it("reads capability slugs from the cache, the database, or the super-admin set", async () => {
		answerGrants();
		prisma.answer("user.findFirst", { isSuperAdmin: false }, { isSuperAdmin: true });

		const loaded = await checker.getUserCapabilitySlugs(USER);
		const cached = await checker.getUserCapabilitySlugs(USER);
		cache.invalidate(USER);
		const superAdmin = await checker.getUserCapabilitySlugs(USER);

		expect(loaded).toEqual(["platform:user.read", "platform:user.update"]);
		expect(cached).toEqual(loaded);
		expect(superAdmin).toHaveLength(PermissionResourceSchema.options.length * PermissionActionSchema.options.length);
		expect(prisma.callsTo("user.findFirst")).toHaveLength(2);
	});

	it("drops a permission an explicit DENY overrides, and a slug the cache holds that is no capability", async () => {
		answerGrants();
		prisma.answer("userPermission.findMany", [{ permission: UPDATE_USER, expiresAt: null }], [{ permission: { action: "UPDATE", resource: "USER" } }]);

		await expect(checker.getUserCapabilitySlugs(USER)).resolves.toEqual(["platform:user.read"]);
		cache.set(USER, { roles: [], permissions: [], capabilities: ["not a slug"], cachedAt: NOW });
		await expect(checker.getUserCapabilitySlugs(USER)).resolves.toEqual([]);
	});

	it("reads the direct permission ids", async () => {
		prisma.answer("userPermission.findMany", [{ permissionId: "perm-1" }]);

		await expect(checker.getUserDirectPermissionIds(USER)).resolves.toEqual(["perm-1"]);
		expect(prisma.argsOf("userPermission.findMany")).toMatchObject([{ where: { userId: USER, effect: "ALLOW", OR: [{ expiresAt: null }, {}] } }]);
	});

	it("reads the roles and permission details, one per action and resource", async () => {
		answerGrants();

		await expect(checker.getUserPermissionDetails(USER)).resolves.toEqual({
			roles: [{ id: "role-1", name: "Admin", description: "Admins" }],
			permissions: [
				{ id: "perm-read-user", action: "READ", resource: "USER", description: "Read users", group: "Users" },
				{ id: "perm-update-user", action: "UPDATE", resource: "USER", description: "Edit users", group: null },
				{ id: "perm-read-user", action: "READ", resource: "NOPE", description: "Read users", group: "Users" },
			],
		});
	});

	it("explains which grants satisfy a permission", async () => {
		prisma.answer("user.findFirst", null, { isSuperAdmin: true }, { isSuperAdmin: false }, { isSuperAdmin: false });

		await expect(checker.checkPermissionWithGrants(USER, "READ", "USER")).resolves.toEqual({ allowed: false, grants: [] });
		await expect(checker.checkPermissionWithGrants(USER, "READ", "USER")).resolves.toMatchObject({ allowed: true, grants: [{ via: "super_admin" }] });
		answerGrants();
		prisma.answer("userPermission.findMany", [
			{ permission: READ_USER, expiresAt: BigInt(LATER) },
			{ permission: READ_USER, expiresAt: null },
			{ permission: READ_USER, expiresAt: null },
			{ permission: UPDATE_USER, expiresAt: null },
		]);
		prisma.answer("rolePermission.findMany", [
			{ roleId: "role-1", permission: READ_USER },
			{ roleId: "gone", permission: READ_USER },
			{ roleId: "role-1", permission: UPDATE_USER },
		]);

		await expect(checker.checkPermissionWithGrants(USER, "READ", "USER")).resolves.toEqual({
			allowed: true,
			grants: [
				{ via: "direct", detail: `expiresAt:${String(LATER)}` },
				{ via: "direct", detail: "Granted directly on this user" },
				{ via: "role", detail: "Assigned role: Admin" },
				{ via: "role", detail: "Assigned role: gone" },
			],
		});
		await expect(checker.checkPermissionWithGrants(USER, "DELETE", "USER")).resolves.toEqual({ allowed: false, grants: [] });
	});
});

describe("CapabilityCatalogReader", () => {
	const prisma = new RecordingPrisma();
	const capability = { id: GRANT_ID, scope: "PLATFORM", label: "Read users", description: null, groupName: null, isSystem: true };

	it("reads the catalog once, by scope or whole, sorted, dropping rows the contract refuses, until invalidated", async () => {
		const reader = new CapabilityCatalogReader(prisma.transactions());
		prisma.answer("capabilityDefinition.findMany", [
			{ ...capability, slug: "user:update", sortOrder: 2 },
			{ ...capability, slug: "user:read", sortOrder: 1 },
			{ ...capability, slug: "user:delete", sortOrder: 1 },
			{ ...capability, slug: "reward:redeem", scope: "MERCHANT", sortOrder: 0 },
			{ ...capability, slug: "", sortOrder: 0 },
		]);

		const all = await reader.listCatalog(undefined);
		const merchant = await reader.listCatalog("MERCHANT");
		reader.invalidate();
		prisma.answer("capabilityDefinition.findMany", []);
		const empty = await reader.listCatalog("PLATFORM");

		expect(all.map((entry) => entry.slug)).toEqual(["reward:redeem", "user:delete", "user:read", "user:update"]);
		expect(merchant.map((entry) => entry.slug)).toEqual(["reward:redeem"]);
		expect(empty).toEqual([]);
		expect(prisma.callsTo("capabilityDefinition.findMany")).toHaveLength(2);
	});
});

describe("PermissionAuditLogReader", () => {
	const prisma = new RecordingPrisma();
	const row = {
		id: "log-1",
		actorKind: "USER",
		actorId: ADMIN,
		impersonatorId: null,
		targetUserId: USER,
		targetRoleId: null,
		permissionId: null,
		action: "role.assign",
		detail: null,
		createdAt: BigInt(NOW),
		updatedAt: BigInt(NOW),
	};

	it("maps each stored actor kind", () => {
		expect(toAuditLogActor({ actorKind: "USER", actorId: ADMIN, impersonatorId: USER })).toEqual({ kind: "USER", userId: ADMIN, impersonatorId: USER });
		expect(toAuditLogActor({ actorKind: "SYSTEM_OPERATION", actorId: "reference_data.sync", impersonatorId: null })).toEqual({
			kind: "SYSTEM_OPERATION",
			operation: "reference_data.sync",
		});
	});

	it("lists a page of entries, continuing after a cursor, with every filter", async () => {
		const reader = new PermissionAuditLogReader(prisma.transactions());
		prisma.answer("permissionAuditLog.count", 2).answer("permissionAuditLog.findMany", [row]);
		const first = await reader.list(ADMIN_ACTOR, auditLogListQuery.schema.parse({ limit: 1 }));
		prisma.reset();
		prisma.answer("permissionAuditLog.count", 1).answer("permissionAuditLog.findMany", [{ ...row, id: "log-2" }]);

		const next = await reader.list(
			ANONYMOUS,
			auditLogListQuery.schema.parse({
				limit: 1,
				cursor: first.nextCursor,
				filter: { action: { eq: "role.assign" }, actorId: { eq: ADMIN }, targetUserId: { eq: USER }, targetRoleId: { eq: TENANT }, createdAt: { gte: NOW } },
			}),
		);

		expect(first.items).toEqual([
			{
				id: "log-1",
				actor: { kind: "USER", userId: ADMIN, impersonatorId: null },
				targetUserId: USER,
				targetRoleId: null,
				permissionId: null,
				action: "role.assign",
				detail: null,
				createdAt: NOW,
				updatedAt: NOW,
			},
		]);
		expect(next.items).toMatchObject([{ id: "log-2" }]);
		expect(prisma.argsOf("permissionAuditLog.findMany")).toMatchObject([
			{
				where: {
					AND: [
						{ AND: [{ isDeleted: false }, { action: {} }, { actorId: { equals: ADMIN } }, { targetUserId: {} }, { targetRoleId: {} }, { createdAt: {} }] },
						{ OR: [{}, {}] },
					],
				},
			},
		]);
	});
});

describe("PrismaPermissionHoldersReader", () => {
	const prisma = new RecordingPrisma();
	const reader = new PrismaPermissionHoldersReader(prisma.transactions());

	beforeEach(() => {
		prisma.reset();
	});

	it("resolves the holders of a permission from roles, location roles, overrides and super-admins", async () => {
		prisma
			.answer("rolePermission.findMany", [{ roleId: "role-1" }, { roleId: "role-1" }])
			.answer("userPermission.findMany", [
				{ userId: "direct", effect: "ALLOW" },
				{ userId: "denied", effect: "DENY" },
			])
			.answer("user.findMany", [{ id: "super" }], [{ id: "role-holder" }, { id: "scoped" }, { id: "direct" }, { id: "denied" }, { id: "super" }])
			.answer("userRole.findMany", [{ userId: "role-holder" }, { userId: "denied" }])
			.answer("membershipLocationScope.findMany", [{ membership: { userId: "scoped" } }]);

		const holders = await reader.holdersOf(ADMIN_ACTOR, "READ", "USER");

		expect([...holders].sort()).toEqual(["direct", "role-holder", "scoped", "super"]);
		expect(prisma.argsOf("userRole.findMany")).toEqual([{ where: { roleId: { in: ["role-1"] }, isDeleted: false }, select: { userId: true } }]);
	});

	it("reads no role holders when no role confers the permission", async () => {
		await expect(reader.holdersOf(systemActor("reference_data.sync", "cli", null, "sync", null), "READ", "USER")).resolves.toEqual([]);
		expect(prisma.operations()).not.toContain("userRole.findMany");
	});
});

describe("PrismaRbacInspectionReadAdapter", () => {
	const prisma = new RecordingPrisma();
	const adapter = new PrismaRbacInspectionReadAdapter(prisma.transactions());

	beforeEach(() => {
		prisma.reset();
	});

	it("reads a user's roles, the roles' permissions and the direct overrides", async () => {
		prisma
			.answer("userRole.findMany", [{ roleId: "role-1" }])
			.answer("role.findMany", [{ name: "Admin" }], [{ id: "role-1", name: "Admin" }])
			.answer("rolePermission.findMany", [{ permission: READ_USER }, { permission: READ_USER }])
			.answer("userPermission.findMany", [
				{ effect: "ALLOW", permission: UPDATE_USER },
				{ effect: "DENY", permission: READ_USER },
			]);

		const result = await adapter.inspect(ADMIN_ACTOR, "inspect", async (reader) => ({
			roleIds: await reader.assignedRoleIds(USER),
			names: await reader.activeRoleNames(["role-1"]),
			effective: await reader.effectiveRoleSet(["role-1"]),
			none: await reader.effectiveRoleSet([]),
			overrides: await reader.directOverrideKeys(USER),
		}));

		expect(result).toEqual({
			roleIds: ["role-1"],
			names: new Set(["Admin"]),
			effective: { roleNames: ["Admin"], permissionKeys: ["READ:USER"] },
			none: { roleNames: [], permissionKeys: [] },
			overrides: { allow: ["UPDATE:USER"], deny: ["READ:USER"] },
		});
	});
});

describe("PrismaRbacGraphReader", () => {
	const prisma = new RecordingPrisma();
	const graph = new PrismaRbacGraphReader(prisma.client);

	beforeEach(() => {
		prisma.reset();
	});

	it("takes the RBAC mutation lock", async () => {
		await new PrismaRbacMutationLock(prisma.client).acquire();

		expect(prisma.sqlOf("$executeRaw")).toEqual(["SELECT pg_advisory_xact_lock(?)"]);
	});

	it("reads the holders of a role and of a permission", async () => {
		prisma
			.answer("rolePermission.findMany", [{ roleId: "role-1" }])
			.answer("userPermission.findMany", [{ userId: "direct" }])
			.answer("userRole.findMany", [{ userId: "holder" }])
			.answer("membershipLocationScope.findMany", [{ membership: { userId: "holder" } }]);

		await expect(graph.holdersOfRole("role-1")).resolves.toEqual(["holder"]);
		await expect(graph.holdersOfPermission("perm-1")).resolves.toEqual(["direct", "holder"]);
		prisma.answer("rolePermission.findMany", []);
		await expect(graph.holdersOfPermission("perm-1")).resolves.toEqual(["direct"]);
	});

	it("reads the permission pairs roles confer, and role names, for no roles reading nothing", async () => {
		prisma.answer("rolePermission.findMany", [{ permission: READ_USER }]).answer("role.findMany", [{ name: "Admin" }]);

		await expect(graph.permissionPairsConferredBy([])).resolves.toEqual([]);
		await expect(graph.activeRoleNames([])).resolves.toEqual(new Set());
		await expect(graph.permissionPairsConferredBy(["role-1"])).resolves.toEqual([READ_USER]);
		await expect(graph.activeRoleNames(["role-1"])).resolves.toEqual(new Set(["Admin"]));
		expect(prisma.callsTo("rolePermission.findMany")).toHaveLength(1);
	});

	it("counts each protected role's active holders in one grouped query", async () => {
		await expect(graph.protectedRoleHolders(["SuperAdmin"])).resolves.toEqual([]);
		prisma
			.answer("role.findMany", [
				{ id: "role-super", name: "SuperAdmin" },
				{ id: "role-admin", name: "Admin" },
			])
			.answer("userRole.groupBy", [{ roleId: "role-super", _count: { _all: 2 } }]);

		await expect(graph.protectedRoleHolders(["SuperAdmin", "Admin"])).resolves.toEqual([
			{ roleId: "role-super", roleName: "SuperAdmin", activeHolders: 2 },
			{ roleId: "role-admin", roleName: "Admin", activeHolders: 0 },
		]);
		expect(prisma.callsTo("userRole.groupBy")).toHaveLength(1);
	});
});

describe("PrismaRbacCatalogReader", () => {
	const prisma = new RecordingPrisma();
	const reader = new PrismaRbacCatalogReader(new PrismaReadExecutor(prisma.transactions()));
	const permissionRow = { ...READ_USER, scope: "GLOBAL", isSystem: true, isDeleted: false, deletedAt: null, createdAt: BigInt(NOW), updatedAt: BigInt(NOW) };
	const roleRow = {
		id: "role-1",
		name: "Admin",
		description: null,
		isActive: true,
		isSystem: true,
		isDeleted: false,
		deletedAt: null,
		createdAt: BigInt(NOW),
		updatedAt: BigInt(NOW),
		kind: "PLATFORM",
	};

	beforeEach(() => {
		prisma.reset();
	});

	it("lists permissions with the group and resource filters and the search", async () => {
		prisma.answer("permission.count", 1).answer("permission.findMany", [permissionRow]);

		const page = await reader.listPermissions(ADMIN_ACTOR, permissionListQuery.schema.parse({ search: "read", filter: { group: { eq: "Users" }, resource: { eq: "USER" } } }));
		await reader.listPermissions(ADMIN_ACTOR, permissionListQuery.schema.parse({ sort: "-group,action,createdAt" }));

		expect(page.items).toEqual([{ id: "perm-read-user", action: "READ", resource: "USER", description: "Read users", group: "Users", isSystem: true }]);
		expect(prisma.argsOf("permission.findMany")).toMatchObject([
			{ where: { AND: [{ isDeleted: false }, { group: {} }, { resource: { equals: "USER" } }, { description: { contains: "read", mode: "insensitive" } }] } },
			{ where: { AND: [{ isDeleted: false }] }, orderBy: [{ group: { sort: "desc", nulls: "last" } }, { action: "asc" }, { createdAt: "asc" }, { id: "asc" }] },
		]);
		await expect(reader.listPermissions(ADMIN_ACTOR, permissionListQuery.schema.parse({ cursor: "abc" }))).rejects.toThrow();
	});

	it("reads one permission and the permission groups", async () => {
		prisma.answer("permission.findFirst", permissionRow, null).answer("permission.findMany", [{ group: "Users" }, { group: "" }, { group: null }]);

		await expect(reader.findPermission(ADMIN_ACTOR, "perm-read-user")).resolves.toMatchObject({ id: "perm-read-user", action: "READ" });
		await expect(reader.findPermission(ADMIN_ACTOR, "perm-read-user")).resolves.toBeNull();
		await expect(reader.listPermissionGroups(ADMIN_ACTOR)).resolves.toEqual(["Users"]);
	});

	it("lists platform roles with the active filter and the search, and reads one", async () => {
		prisma
			.answer("role.count", 1)
			.answer("role.findMany", [roleRow])
			.answer("role.findFirst", { ...roleRow, deletedAt: BigInt(NOW) }, null);

		const page = await reader.listRoles(ADMIN_ACTOR, roleListQuery.schema.parse({ search: "adm", filter: { isActive: { eq: "true" } } }));
		await reader.listRoles(ADMIN_ACTOR, roleListQuery.schema.parse({ sort: "-createdAt" }));

		expect(page.items).toEqual([{ id: "role-1", name: "Admin", description: null, isActive: true, kind: "PLATFORM" }]);
		await expect(reader.findRole(ADMIN_ACTOR, "role-1")).resolves.toMatchObject({ id: "role-1", name: "Admin" });
		await expect(reader.findRole(ADMIN_ACTOR, "role-1")).resolves.toBeNull();
		expect(prisma.argsOf("role.findMany")).toMatchObject([
			{ where: { AND: [{ isDeleted: false, tenantId: null }, { isActive: {} }, { name: { contains: "adm" } }] } },
			{ where: { AND: [{ isDeleted: false, tenantId: null }] }, orderBy: [{ createdAt: "desc" }, { id: "desc" }] },
		]);
	});
});

describe("PrismaSupportAccessReadRepository", () => {
	const prisma = new RecordingPrisma();
	const repository = new PrismaSupportAccessReadRepository(prisma.transactions());
	const person = { id: USER, fullName: "Sam Support", email: "sam@acme.test" };
	const approver = { id: ADMIN, fullName: "Olive Owner", email: "olive@acme.test" };
	const row = {
		id: GRANT_ID,
		tenantId: TENANT,
		mode: "READ_ONLY",
		status: "ACTIVE",
		expiresAt: BigInt(LATER),
		createdAt: BigInt(NOW),
		tenant: { id: TENANT, slug: "brew", displayName: "Brew" },
		supportUser: person,
		tenantApprovedById: ADMIN,
		reason: "Customer ticket",
		ticketRef: null,
		revokedAt: null,
	};
	const detail = {
		id: GRANT_ID,
		tenantId: TENANT,
		mode: "READ_ONLY",
		status: "ACTIVE",
		expiresAt: LATER,
		createdAt: NOW,
		tenant: { id: TENANT, slug: "brew", displayName: "Brew" },
		supportUser: person,
		approvedBy: approver,
		reason: "Customer ticket",
		ticketRef: null,
		revokedAt: null,
	};

	beforeEach(() => {
		prisma.reset();
	});

	it("lists grants for platform admins with their approvers, continuing after a cursor", async () => {
		prisma.answer("supportAccessGrant.count", 2).answer("supportAccessGrant.findMany", [row]).answer("user.findMany", [approver]);
		const first = await repository.listForAdmin(ADMIN_ACTOR, supportAccessGrantListQuery.schema.parse({ limit: 1 }));
		prisma.reset();
		prisma.answer("supportAccessGrant.count", 1).answer("supportAccessGrant.findMany", [{ ...row, tenantApprovedById: null, revokedAt: BigInt(LATER) }]);

		const next = await repository.listForAdmin(
			ADMIN_ACTOR,
			supportAccessGrantListQuery.schema.parse({ limit: 1, cursor: first.nextCursor, filter: { status: { eq: "ACTIVE" }, tenantId: { eq: TENANT } } }),
		);

		expect(first.items).toEqual([detail]);
		expect(next.items).toEqual([{ ...detail, approvedBy: null, revokedAt: LATER }]);
		expect(prisma.operations()).not.toContain("user.findMany");
	});

	it("lists a tenant's grants for its owner, by slug or id, and nothing for a non-owner", async () => {
		prisma.answer("tenant.findFirst", null, { id: TENANT }).answer("supportAccessGrant.findMany", [row]).answer("user.findMany", []);

		await expect(repository.listForTenantOwner(ADMIN_ACTOR, "brew", ADMIN)).resolves.toBeNull();
		await expect(repository.listForTenantOwner(ADMIN_ACTOR, TENANT, ADMIN)).resolves.toEqual([{ ...detail, approvedBy: null }]);
		expect(prisma.argsOf("tenant.findFirst")).toMatchObject([
			{ where: { OR: [{ slug: "brew" }, { slugHistory: { some: { slug: "brew" } } }] } },
			{ where: { OR: [{ slug: TENANT }, { slugHistory: { some: { slug: TENANT } } }, { id: TENANT }] } },
		]);
	});
});

describe("RequestTenantAdapter", () => {
	it("reads the verified tenant and store of the request, or nothing outside one", () => {
		const context = new RequestContextService();
		const adapter = new RequestTenantAdapter(context);

		const seed = { correlationId: "req-1", ip: undefined, userAgent: undefined, edgeLocation: undefined };

		expect(adapter.current()).toEqual({});
		expect(context.run(seed, () => adapter.current())).toEqual({});
		expect(
			context.run(seed, () => {
				context.bindTenant({ tenantId: TENANT, locationId: "store-1" });
				return adapter.current();
			}),
		).toEqual({ tenantId: TENANT, locationId: "store-1" });
	});
});
