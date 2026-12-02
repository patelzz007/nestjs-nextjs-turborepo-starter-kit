import { Logger } from "@nestjs/common";
import { epochMs, getPermissionDefinitions } from "@workspace/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RecordingPrisma } from "../../../../../../e2e/support/recording-prisma";
import { TransactionalEventCollector } from "../../../../../platform/application/events/transactional-event-collector";
import type { IdentitySessionsPort } from "../../../../../platform/application/ports/identity-sessions.port";
import { LoadTestUserConfinedError } from "../../../../../platform/domain/errors/load-test-user-confined.error";
import { RequestContextService } from "../../../../../platform/infrastructure/context/request-context";
import { PermissionAggregate, type PermissionState } from "../../../domain/aggregates/permission.aggregate";
import { RoleAggregate, type RoleState } from "../../../domain/aggregates/role.aggregate";
import { SupportAccessGrantAggregate, type SupportAccessGrantState } from "../../../domain/aggregates/support-access-grant.aggregate";
import { UserAuthorizationAggregate, type UserAuthorizationState } from "../../../domain/aggregates/user-authorization.aggregate";
import { AuthorizationScopeFactory } from "../authorization-scope.factory";
import { AUTHORIZATION_CATALOG_SYNC_LOCK_KEY, PrismaAuthorizationCatalogStore } from "../prisma-authorization-catalog.store";
import { PrismaPermissionAuditWriter } from "../prisma-permission-audit.writer";
import { PrismaPermissionRepository } from "../prisma-permission.repository";
import { PrismaRoleRepository } from "../prisma-role.repository";
import { PrismaSupportAccessGrantRepository } from "../prisma-support-access-grant.repository";
import { PrismaUserAuthorizationRepository } from "../prisma-user-authorization.repository";

const NOW = epochMs(1_800_000_000_000);
const LATER = epochMs(1_800_000_060_000);
const USER = "11111111-1111-4111-8111-111111111111";
const ADMIN = "22222222-2222-4222-8222-222222222222";
const TENANT = "33333333-3333-4333-8333-333333333333";
const PERMISSION_ID = "44444444-4444-4444-8444-444444444444";
const ROLE_ID = "55555555-5555-4555-8555-555555555555";
const GRANT_ID = "66666666-6666-4666-8666-666666666666";
/** The batch size the expiry jobs read with. */
const BATCH = 10;
/** Every repository and port an authorization scope holds. */
const SCOPE_MEMBERS = 12;

const PERMISSION_STATE: PermissionState = {
	id: PERMISSION_ID,
	action: "READ",
	resource: "USER",
	scope: "GLOBAL",
	description: "Read users",
	group: "Users",
	isSystem: false,
	isDeleted: false,
	deletedAt: null,
	createdAt: NOW,
	updatedAt: NOW,
};
const PERMISSION_ROW = { ...PERMISSION_STATE, createdAt: BigInt(NOW), updatedAt: BigInt(NOW) };

describe("PrismaPermissionRepository", () => {
	const prisma = new RecordingPrisma();
	const repository = new PrismaPermissionRepository(prisma.client);

	beforeEach(() => {
		prisma.reset();
	});

	it("finds a live permission, or one including deleted ones", async () => {
		prisma.answer("permission.findFirst", PERMISSION_ROW, null, { ...PERMISSION_ROW, isDeleted: true, deletedAt: BigInt(NOW) }, null);

		await expect(repository.findLive(PERMISSION_ID)).resolves.toMatchObject({});
		await expect(repository.findLive(PERMISSION_ID)).resolves.toBeNull();
		await expect(repository.findIncludingDeleted(PERMISSION_ID)).resolves.toMatchObject({});
		await expect(repository.findIncludingDeleted(PERMISSION_ID)).resolves.toBeNull();
	});

	it("knows whether a GLOBAL permission exists for a known pair", async () => {
		prisma.answer("permission.count", 1, 0);

		await expect(repository.existsForPair({ action: "READ", resource: "USER" })).resolves.toBe(true);
		await expect(repository.existsForPair({ action: "READ", resource: "USER" })).resolves.toBe(false);
		await expect(repository.existsForPair({ action: "NOPE", resource: "USER" })).resolves.toBe(false);
		await expect(repository.existsForPair({ action: "READ", resource: "NOPE" })).resolves.toBe(false);
		expect(prisma.callsTo("permission.count")).toHaveLength(2);
	});

	it("counts and reads live permissions, reading nothing for none", async () => {
		prisma.answer("permission.count", 2).answer("permission.findMany", [{ action: "READ", resource: "USER" }]);

		await expect(repository.countLive([])).resolves.toBe(0);
		await expect(repository.findLivePairs([])).resolves.toEqual([]);
		await expect(repository.countLive([PERMISSION_ID])).resolves.toBe(2);
		await expect(repository.findLivePairs([PERMISSION_ID])).resolves.toEqual([{ action: "READ", resource: "USER" }]);
	});

	it("writes each change of a permission and reads it back", async () => {
		prisma.answer("permission.findUniqueOrThrow", PERMISSION_ROW);
		const created = PermissionAggregate.create({ id: PERMISSION_ID, action: "READ", resource: "USER", description: "Read users", group: "Users" }, NOW);
		const edited = PermissionAggregate.rehydrate(PERMISSION_STATE);
		edited.revise({ description: "Read accounts" }, LATER);
		edited.revise({ group: "Accounts" }, LATER);
		edited.remove(LATER);
		edited.restore(LATER);

		await expect(repository.save(created)).resolves.toMatchObject({ id: PERMISSION_ID, createdAt: NOW });
		await repository.save(edited);

		expect(prisma.argsOf("permission.create")).toMatchObject([{ data: { id: PERMISSION_ID, isSystem: false } }]);
		expect(prisma.argsOf("permission.update")).toEqual([
			{ where: { id: PERMISSION_ID }, data: { description: "Read accounts", updatedAt: LATER } },
			{ where: { id: PERMISSION_ID }, data: { group: "Accounts", updatedAt: LATER } },
			{ where: { id: PERMISSION_ID }, data: { isDeleted: true, deletedAt: null, updatedAt: LATER } },
			{ where: { id: PERMISSION_ID }, data: { isDeleted: false, deletedAt: null, updatedAt: LATER } },
		]);
	});
});

const ROLE_STATE: RoleState = {
	id: ROLE_ID,
	name: "Support",
	description: null,
	isActive: true,
	isSystem: false,
	isDeleted: false,
	deletedAt: null,
	createdAt: NOW,
	updatedAt: NOW,
};
const ROLE_ROW = { ...ROLE_STATE, createdAt: BigInt(NOW), updatedAt: BigInt(NOW), deletedAt: BigInt(NOW) };

describe("PrismaRoleRepository", () => {
	const prisma = new RecordingPrisma();
	const repository = new PrismaRoleRepository(prisma.client);

	beforeEach(() => {
		prisma.reset();
	});

	it("finds platform roles by id, including deleted ones, and by name", async () => {
		prisma.answer("role.findFirst", ROLE_ROW, null, ROLE_ROW, null, ROLE_ROW, null).answer("role.count", 1, 0);

		await expect(repository.findLive(ROLE_ID)).resolves.toMatchObject({});
		await expect(repository.findLive(ROLE_ID)).resolves.toBeNull();
		await expect(repository.findIncludingDeleted(ROLE_ID)).resolves.toMatchObject({});
		await expect(repository.findIncludingDeleted(ROLE_ID)).resolves.toBeNull();
		await expect(repository.findLiveByName("Support")).resolves.toMatchObject({});
		await expect(repository.findLiveByName("Support")).resolves.toBeNull();
		await expect(repository.isNameTaken("Support")).resolves.toBe(true);
		await expect(repository.isNameTaken("Support")).resolves.toBe(false);
		expect(prisma.argsOf("role.findFirst")).toMatchObject([{ where: { tenantId: null } }, {}, {}, {}, {}, {}]);
	});

	it("writes each change of a role and reads it back", async () => {
		prisma.answer("role.findUniqueOrThrow", { ...ROLE_ROW, deletedAt: null });
		const created = RoleAggregate.create({ id: ROLE_ID, name: "Support", description: null }, NOW);
		const edited = RoleAggregate.rehydrate(ROLE_STATE);
		edited.revise({ name: "Helpdesk", description: "Answers tickets", isActive: false }, LATER);
		edited.revise({}, LATER);
		edited.syncPermissions([], ADMIN, LATER);
		edited.syncPermissions([PERMISSION_ID], ADMIN, LATER);
		edited.remove(LATER);
		edited.restore(LATER);

		await expect(repository.save(created)).resolves.toMatchObject({ id: ROLE_ID, deletedAt: null });
		await repository.save(edited);

		expect(prisma.argsOf("role.create")).toEqual([{ data: { id: ROLE_ID, name: "Support", description: null, isSystem: false } }]);
		expect(prisma.argsOf("role.update")).toMatchObject([
			{ data: { name: "Helpdesk", description: "Answers tickets", isActive: false, updatedAt: LATER } },
			{ data: { updatedAt: LATER } },
			{ data: { isDeleted: true } },
			{ data: { isDeleted: false, isActive: true } },
		]);
		expect(prisma.argsOf("rolePermission.createMany")).toEqual([{ data: [{ roleId: ROLE_ID, permissionId: PERMISSION_ID, assignedBy: ADMIN }], skipDuplicates: true }]);
		expect(prisma.callsTo("rolePermission.updateMany")).toHaveLength(3);
	});
});

describe("PrismaUserAuthorizationRepository", () => {
	const prisma = new RecordingPrisma();
	const repository = new PrismaUserAuthorizationRepository(prisma.client);
	const loaded: UserAuthorizationState = {
		userId: USER,
		isSuperAdmin: false,
		roleIds: [ROLE_ID],
		overrides: [{ id: "o-1", permissionId: PERMISSION_ID, effect: "ALLOW", expiresAt: NOW }],
	};

	beforeEach(() => {
		prisma.reset();
	});

	it("loads an account's roles and overrides, and nothing for a missing account", async () => {
		prisma
			.answer("user.findFirst", { id: USER, isSuperAdmin: true }, null)
			.answer("userRole.findMany", [
				{ userId: USER, roleId: ROLE_ID },
				{ userId: ADMIN, roleId: "other" },
			])
			.answer("userPermission.findMany", [
				{ id: "o-1", userId: USER, permissionId: PERMISSION_ID, effect: "ALLOW", expiresAt: BigInt(NOW) },
				{ id: "o-2", userId: USER, permissionId: "p-2", effect: "DENY", expiresAt: null },
			]);

		const account = await repository.findForAccount(USER);

		expect(account?.assignedRoleIds).toEqual([ROLE_ID]);
		expect(account?.account).toMatchObject({ isSuperAdmin: true });
		expect(account?.overridesWithEffect("DENY")).toEqual([{ id: "o-2", permissionId: "p-2", effect: "DENY", expiresAt: null }]);
		await expect(repository.findForAccount(USER)).resolves.toBeNull();
	});

	it("loads every account with an expired override in two queries, and none when there is none", async () => {
		await expect(repository.findWithExpiredOverrides(NOW, BATCH)).resolves.toEqual([]);
		prisma.answer(
			"userPermission.findMany",
			[
				{ userId: USER, user: { isSuperAdmin: false } },
				{ userId: ADMIN, user: { isSuperAdmin: false } },
			],
			[],
		);
		prisma.answer("userRole.findMany", [{ userId: ADMIN, roleId: ROLE_ID }]);

		const accounts = await repository.findWithExpiredOverrides(NOW, BATCH);

		expect(accounts.map((account) => [account.userId, account.assignedRoleIds])).toEqual([
			[USER, []],
			[ADMIN, [ROLE_ID]],
		]);
		expect(prisma.callsTo("userRole.findMany")).toHaveLength(1);
	});

	it("assigns, unassigns and syncs roles, refusing a load-test user", async () => {
		prisma.answer("user.findFirst", { isLoadTestUser: false }, { isLoadTestUser: false }, { isLoadTestUser: true });
		const account = UserAuthorizationAggregate.rehydrate(loaded);
		account.assignRole("role-2", ADMIN);
		account.unassignRole(ROLE_ID);
		account.syncRoles([], ADMIN);
		account.syncRoles(["role-3"], ADMIN);

		await repository.save(account);
		const confined = UserAuthorizationAggregate.rehydrate(loaded);
		confined.assignRole("role-2", ADMIN);
		await expect(repository.save(confined)).rejects.toBeInstanceOf(LoadTestUserConfinedError);

		expect(prisma.argsOf("userRole.upsert")).toMatchObject([{ where: { userId_roleId: { userId: USER, roleId: "role-2" } }, create: { assignedBy: ADMIN } }]);
		expect(prisma.argsOf("userRole.createMany")).toEqual([{ data: [{ userId: USER, roleId: "role-3", assignedBy: ADMIN }], skipDuplicates: true }]);
		expect(prisma.callsTo("userRole.updateMany")).toHaveLength(4);
	});

	it("grants, re-grants, revokes and syncs direct permissions, and retires expired overrides", async () => {
		prisma.answer("userPermission.findFirst", null, { id: "o-1" }, { id: "o-1" });
		const account = UserAuthorizationAggregate.rehydrate(loaded);
		account.grantPermission({ permissionId: "p-new", effect: "DENY", expiresAt: undefined }, ADMIN);
		account.grantPermission({ permissionId: PERMISSION_ID, effect: "ALLOW", expiresAt: LATER }, ADMIN);
		account.grantPermission({ permissionId: PERMISSION_ID, effect: "ALLOW", expiresAt: undefined }, ADMIN);
		account.revokePermission(PERMISSION_ID);
		account.syncAllowGrants([], ADMIN);
		account.syncAllowGrants(["p-allow"], ADMIN);

		await repository.save(account);
		const expiring = UserAuthorizationAggregate.rehydrate(loaded);
		expiring.expireOverrides(LATER);
		await repository.save(expiring);

		expect(prisma.argsOf("userPermission.create")).toEqual([{ data: { userId: USER, permissionId: "p-new", effect: "DENY", expiresAt: null, assignedBy: ADMIN } }]);
		expect(prisma.argsOf("userPermission.update")).toMatchObject([{ where: { id: "o-1" }, data: { effect: "ALLOW", expiresAt: LATER } }, { where: { id: "o-1" } }]);
		expect(prisma.argsOf("userPermission.createMany")).toEqual([{ data: [{ userId: USER, permissionId: "p-allow", assignedBy: ADMIN }], skipDuplicates: true }]);
		expect(prisma.argsOf("userPermission.updateMany")).toContainEqual({
			where: { id: { in: ["o-1"] }, isDeleted: false },
			data: { isDeleted: true, deletedAt: LATER, updatedAt: LATER },
		});
	});
});

const GRANT_STATE: SupportAccessGrantState = {
	id: GRANT_ID,
	tenantId: TENANT,
	supportUserId: USER,
	mode: "READ_ONLY",
	status: "PENDING_TENANT_APPROVAL",
	reason: "Customer ticket 42",
	ticketRef: null,
	tenantApprovedById: null,
	expiresAt: LATER,
	revokedAt: null,
	createdAt: NOW,
};
const GRANT_ROW = { ...GRANT_STATE, expiresAt: BigInt(LATER), createdAt: BigInt(NOW) };

describe("PrismaSupportAccessGrantRepository", () => {
	const prisma = new RecordingPrisma();
	const repository = new PrismaSupportAccessGrantRepository(prisma.client);

	beforeEach(() => {
		prisma.reset();
	});

	it("finds and adds a grant", async () => {
		prisma.answer("supportAccessGrant.findUnique", { ...GRANT_ROW, revokedAt: BigInt(LATER) }, null).answer("supportAccessGrant.create", GRANT_ROW);

		await expect(repository.findById(GRANT_ID)).resolves.toMatchObject({});
		await expect(repository.findById(GRANT_ID)).resolves.toBeNull();
		await expect(repository.add(SupportAccessGrantAggregate.request({ ...GRANT_STATE, durationMinutes: 1 }, NOW))).resolves.toEqual(GRANT_STATE);
	});

	it("locks the grants due for expiry, reading none when none are due", async () => {
		await expect(repository.findDueForExpiry(LATER, BATCH)).resolves.toEqual([]);
		prisma.answer("$queryRaw", [{ id: GRANT_ID }]).answer("supportAccessGrant.findMany", [GRANT_ROW]);

		await expect(repository.findDueForExpiry(LATER, BATCH)).resolves.toHaveLength(1);
		expect(prisma.sqlOf("$queryRaw").every((sql) => sql.includes("FOR UPDATE SKIP LOCKED"))).toBe(true);
	});

	it("saves a transition compared-and-set on the loaded status", async () => {
		prisma.answer("supportAccessGrant.updateMany", { count: 1 }, { count: 0 });
		const grant = SupportAccessGrantAggregate.rehydrate(GRANT_STATE);
		grant.revoke(LATER);

		await expect(repository.save(grant)).resolves.toBe("saved");
		await expect(repository.save(grant)).resolves.toBe("lost");
		expect(prisma.argsOf("supportAccessGrant.updateMany")).toMatchObject([
			{ where: { id: GRANT_ID, status: "PENDING_TENANT_APPROVAL" }, data: { status: "REVOKED", revokedAt: LATER } },
			{},
		]);
	});
});

describe("PrismaPermissionAuditWriter", () => {
	const prisma = new RecordingPrisma();
	const context = new RequestContextService();
	const writer = new PrismaPermissionAuditWriter(prisma.client, context);

	beforeEach(() => {
		prisma.reset();
	});

	it("appends a user's entry with the request's correlation id and impersonator", async () => {
		await context.run({ correlationId: "corr-1", ip: undefined, userAgent: undefined, edgeLocation: undefined }, async () => {
			context.bindPrincipal({
				userId: USER,
				impersonatorId: ADMIN,
				impersonationSessionId: "imp-1",
				authMethod: "BEARER_TOKEN",
				sessionId: undefined,
				identity: { email: "user@acme.test", fullName: undefined },
			});
			await writer.append({
				actor: { kind: "USER", userId: USER },
				action: "ROLE_ASSIGNED",
				targetUserId: USER,
				targetRoleId: ROLE_ID,
				permissionId: PERMISSION_ID,
				detail: "x",
			});
		});
		await context.run({ correlationId: "corr-2", ip: undefined, userAgent: undefined, edgeLocation: undefined }, async () => {
			await writer.append({ actor: { kind: "USER", userId: USER }, action: "ROLE_ASSIGNED" });
		});

		expect(prisma.argsOf("permissionAuditLog.create")).toEqual([
			{
				data: {
					actorKind: "USER",
					actorId: USER,
					targetUserId: USER,
					targetRoleId: ROLE_ID,
					permissionId: PERMISSION_ID,
					action: "ROLE_ASSIGNED",
					detail: "x",
					correlationId: "corr-1",
					impersonatorId: ADMIN,
				},
			},
			{
				data: {
					actorKind: "USER",
					actorId: USER,
					targetUserId: null,
					targetRoleId: null,
					permissionId: null,
					action: "ROLE_ASSIGNED",
					detail: null,
					correlationId: "corr-2",
					impersonatorId: null,
				},
			},
		]);
	});

	it("appends a system operation's entry outside a request, and retires old entries", async () => {
		prisma.answer("permissionAuditLog.updateMany", { count: 3 });

		await writer.append({ actor: { kind: "SYSTEM_OPERATION", operation: "reference_data.sync" }, action: "ROLE_CREATED" });
		await expect(writer.retireCreatedBefore(NOW, LATER)).resolves.toBe(3);

		expect(prisma.argsOf("permissionAuditLog.create")).toMatchObject([{ data: { actorKind: "SYSTEM_OPERATION", actorId: "reference_data.sync", correlationId: null } }]);
		expect(prisma.argsOf("permissionAuditLog.updateMany")).toEqual([
			{ where: { isDeleted: false, createdAt: { lt: BigInt(NOW) } }, data: { isDeleted: true, deletedAt: LATER } },
		]);
	});
});

describe("PrismaAuthorizationCatalogStore", () => {
	const prisma = new RecordingPrisma();
	const store = new PrismaAuthorizationCatalogStore(prisma.client);
	const definitions = getPermissionDefinitions();

	beforeEach(() => {
		prisma.reset();
	});

	afterEach(() => {
		vi.restoreAllMocks();
	});

	it("takes the catalog sync lock", async () => {
		await store.lockCatalogSync();

		expect(prisma.firstCall("$executeRaw")).toContain(AUTHORIZATION_CATALOG_SYNC_LOCK_KEY);
	});

	it("creates missing permissions, corrects stale ones and reports the orphans", async () => {
		const rows = definitions.map((definition, index: number) => ({
			id: `p-${String(index)}`,
			action: definition.action,
			resource: definition.resource,
			scope: definition.scope ?? "GLOBAL",
			description: definition.description,
			group: definition.group,
			isSystem: definition.isSystem ?? false,
		}));
		const [, second, third, fourth, ...rest] = rows;
		prisma.answer("permission.findMany", [
			{ ...second, description: "old" },
			{ ...third, group: "old" },
			{ ...fourth, isSystem: fourth?.isSystem !== true },
			...rest,
			{ id: "operator", action: "READ", resource: "OPERATOR", scope: "GLOBAL", description: null, group: null, isSystem: false },
		]);

		const log = vi.spyOn(Logger.prototype, "log").mockImplementation((): void => undefined);

		const result = await store.syncPermissionDefinitions(definitions);

		expect(log).toHaveBeenCalledOnce();
		expect(result.created).toHaveLength(1);
		expect(result.updated).toHaveLength(3);
		expect(result.orphaned).toEqual([{ id: "operator", action: "READ", resource: "OPERATOR" }]);
	});

	it("converges the PLATFORM capabilities", async () => {
		await expect(store.convergePlatformCapabilities()).resolves.toEqual({ created: 0, updated: 0 });
	});
});

describe("AuthorizationScopeFactory", () => {
	it("binds every authorization repository and port to the unit-of-work transaction", () => {
		const prisma = new RecordingPrisma();
		const sessions: IdentitySessionsPort = { revokeAllSessions: (): Promise<void> => Promise.resolve() };
		const events = new TransactionalEventCollector();

		const scope = new AuthorizationScopeFactory({ forTransaction: (): IdentitySessionsPort => sessions }, new RequestContextService()).create(prisma.client, events);

		expect(scope.identitySessions).toBe(sessions);
		expect(scope.events).toBe(events);
		expect(Object.keys(scope)).toHaveLength(SCOPE_MEMBERS);
	});
});
