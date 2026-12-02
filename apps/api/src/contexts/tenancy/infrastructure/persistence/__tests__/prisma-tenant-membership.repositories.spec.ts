import { Prisma } from "@prisma/client";
import { epochMs } from "@workspace/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RecordingPrisma } from "../../../../../../e2e/support/recording-prisma";
import { LoadTestUserConfinedError } from "../../../../../platform/domain/errors/load-test-user-confined.error";
import { ConcurrentModificationError } from "../../../../../platform/infrastructure/persistence/persistence.errors";
import { Membership } from "../../../domain/aggregates/membership.aggregate";
import { Tenant } from "../../../domain/aggregates/tenant.aggregate";
import { AlreadyMemberError, TenantNotProvisioningError, TenantSlugTakenError } from "../../../domain/errors/tenants.errors";
import { LocationScope } from "../../../domain/value-objects/location-scope.value-object";
import { PrismaMembershipRepository } from "../prisma-membership.repository";
import { PrismaTenantRepository } from "../prisma-tenant.repository";
import { allocateUniqueTenantSlug, slugifyTenantName } from "../tenant-slug";

const NOW = epochMs(1_800_000_000_000);
const TENANT = "33333333-3333-4333-8333-333333333333";
const USER = "11111111-1111-4111-8111-111111111111";
const STORE = "44444444-4444-4444-8444-444444444444";
const CONTACT = "owner@kopi.example";

function provisioned(): Tenant {
	return Tenant.provision(TENANT, "kopi", "Kopi", { category: "F&B", city: "KUALA_LUMPUR", contactEmail: CONTACT }, USER, "onboarding", NOW);
}

function loadedTenant(state = "ACTIVE"): Tenant {
	return Tenant.rehydrate({ id: TENANT, slug: "kopi", displayName: "Kopi", lifecycleState: state, deletionGraceEndsAt: null });
}

describe("tenant slugs", () => {
	it("slugs a display name, falling back to a fixed word for a name too short", () => {
		expect(slugifyTenantName("Kopi Corner!")).toBe("kopi-corner");
		expect(slugifyTenantName("☕")).toBe("merchant");
	});

	it("skips slugs in use now or before, and gives up after a hundred", async () => {
		const prisma = new RecordingPrisma();
		prisma.answer("tenant.findFirst", { id: "taken" }, null).answer("tenantSlugHistory.findFirst", { id: "old" }, null);

		await expect(allocateUniqueTenantSlug(prisma.client, "Kopi")).resolves.toBe("kopi-3");
		prisma.reset();
		prisma.answer("tenant.findFirst", { id: "taken" });
		await expect(allocateUniqueTenantSlug(prisma.client, "Kopi")).rejects.toThrow('Unable to allocate tenant slug for "Kopi"');
	});
});

describe("PrismaTenantRepository", () => {
	const prisma = new RecordingPrisma();
	const repository = new PrismaTenantRepository(prisma.client);

	beforeEach(() => {
		prisma.reset();
		prisma.answer("$queryRaw", [{ correlationId: "corr-1" }]).answer("role.findMany", [], []);
		vi.useFakeTimers({ now: NOW });
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it("allocates a slug and creates a tenant with its profile, placement, role copies and lifecycle event", async () => {
		await expect(repository.allocateSlug("Kopi")).resolves.toBe("kopi");

		await repository.add(provisioned());

		expect(prisma.argsOf("tenant.create")).toMatchObject([
			{
				data: {
					id: TENANT,
					slug: "kopi",
					lifecycleState: "PROVISIONING",
					merchantProfile: { create: { category: "F&B", city: "KUALA_LUMPUR", contactEmail: CONTACT, kybStatus: "PENDING" } },
					placement: { create: { kind: "SHARED", regionCode: "default" } },
				},
			},
		]);
		expect(prisma.argsOf("tenantLifecycleEvent.create")).toMatchObject([{ data: { tenantId: TENANT, toState: "PROVISIONING", actorUserId: USER, correlationId: "corr-1" } }]);
		expect(repository.nextId()).toHaveLength(36);
	});

	it("refuses a tenant without a provisioning profile, and a taken slug", async () => {
		await expect(repository.add(loadedTenant())).rejects.toThrow(`Tenant ${TENANT} has no provisioning profile`);
		prisma.rejectWith("tenant.create", new Prisma.PrismaClientKnownRequestError("duplicate", { code: "P2002", clientVersion: "test" }));

		await expect(repository.add(provisioned())).rejects.toBeInstanceOf(TenantSlugTakenError);
	});

	it("finds a live tenant by id, by slug or old slug, and by id as a route key", async () => {
		const row = { id: TENANT, slug: "kopi", displayName: "Kopi", lifecycleState: "ACTIVE", deletionGraceEndsAt: BigInt(NOW) };
		prisma.answer("tenant.findFirst", row, null, { ...row, deletionGraceEndsAt: null }, null);

		await expect(repository.findById(TENANT)).resolves.toMatchObject({ id: TENANT, deletionGraceEndsAt: NOW });
		await expect(repository.findById(TENANT)).resolves.toBeNull();
		await expect(repository.findByRouteKey("kopi")).resolves.toMatchObject({ slug: "kopi", deletionGraceEndsAt: null });
		await expect(repository.findByRouteKey(TENANT)).resolves.toBeNull();

		const [, , bySlug, byId] = prisma.argsOf("tenant.findFirst");
		expect(bySlug).toMatchObject({ where: { OR: [{ slug: "kopi" }, { slugHistory: { some: { slug: "kopi" } } }] } });
		expect(byId).toMatchObject({ where: { OR: [{ slug: TENANT }, { slugHistory: { some: { slug: TENANT } } }, { id: TENANT }] } });
	});

	it("reads the merchant's city, or none", async () => {
		prisma.answer("tenant.findFirst", { merchantProfile: { city: "PENANG" } }, { merchantProfile: null }, null);

		await expect(repository.findMerchantCity(TENANT)).resolves.toBe("PENANG");
		await expect(repository.findMerchantCity(TENANT)).resolves.toBeNull();
		await expect(repository.findMerchantCity(TENANT)).resolves.toBeNull();
	});

	it("saves a lifecycle move by compare-and-set and records it, renaming only when the name changed", async () => {
		prisma.answer("tenant.updateMany", { count: 1 });
		const onboarding = loadedTenant("PROVISIONING");
		onboarding.renameAtOnboarding("Kopi Corner");
		onboarding.activate(USER, NOW);
		const active = loadedTenant();

		await repository.save(onboarding);
		await repository.save(active);

		expect(prisma.argsOf("tenant.updateMany")).toEqual([
			{
				where: { id: TENANT, lifecycleState: "PROVISIONING", isDeleted: false },
				data: { lifecycleState: "ACTIVE", deletionGraceEndsAt: null, displayName: "Kopi Corner", updatedAt: BigInt(NOW) },
			},
			{ where: { id: TENANT, lifecycleState: "ACTIVE", isDeleted: false }, data: { lifecycleState: "ACTIVE", deletionGraceEndsAt: null, updatedAt: BigInt(NOW) } },
		]);
		expect(prisma.argsOf("tenantLifecycleEvent.create")).toHaveLength(1);
	});

	it("refuses to save a tenant never persisted, and reports a lost compare-and-set", async () => {
		await expect(repository.save(provisioned())).rejects.toThrow(`Tenant ${TENANT} was never persisted`);
		await expect(repository.save(loadedTenant("PROVISIONING"))).rejects.toBeInstanceOf(TenantNotProvisioningError);
		await expect(repository.save(loadedTenant())).rejects.toBeInstanceOf(ConcurrentModificationError);
	});
});

describe("PrismaMembershipRepository", () => {
	const prisma = new RecordingPrisma();
	const repository = new PrismaMembershipRepository(prisma.client);
	const row = {
		id: "m-1",
		tenantId: TENANT,
		userId: USER,
		role: "CASHIER",
		status: "ACTIVE",
		displayName: null,
		locationScopes: [{ scopeType: "SELECTED", locationId: STORE }],
		createdAt: BigInt(NOW),
		updatedAt: BigInt(NOW),
	};

	beforeEach(() => {
		prisma.reset();
		vi.useFakeTimers({ now: NOW });
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it("knows a live membership", async () => {
		prisma.answer("membership.findFirst", { id: "m-1" }, null);

		await expect(repository.existsLive(TENANT, USER)).resolves.toBe(true);
		await expect(repository.existsLive(TENANT, USER)).resolves.toBe(false);
		expect(repository.nextId()).toHaveLength(36);
	});

	it("locks and loads a membership by id, by user, and an active one", async () => {
		prisma.answer("membership.findFirst", row, null, row);

		await expect(repository.getLiveForUpdate(TENANT, "m-1")).resolves.toMatchObject({ id: "m-1" });
		await expect(repository.getOwnLiveForUpdate(TENANT, USER)).resolves.toBeNull();
		await expect(repository.getOwnActiveForUpdate(TENANT, USER)).resolves.toMatchObject({ userId: USER });

		expect(prisma.sqlOf("$queryRaw").every((sql) => sql.endsWith("FOR UPDATE"))).toBe(true);
		expect(prisma.argsOf("membership.findFirst")).toMatchObject([
			{ where: { id: "m-1", tenantId: TENANT, isDeleted: false } },
			{ where: { tenantId: TENANT, userId: USER, isDeleted: false } },
			{ where: { tenantId: TENANT, userId: USER, isDeleted: false, status: "ACTIVE" } },
		]);
	});

	it("adds a membership on the tenant's copy of its role, with its store scope", async () => {
		prisma.answer("user.findFirst", { isLoadTestUser: false }).answer("role.findFirst", { id: "role-1" });

		await repository.add(Membership.grant("m-1", TENANT, USER, "CASHIER", LocationScope.selected([STORE]), NOW), "Already a member");

		expect(prisma.argsOf("membership.create")).toEqual([
			{
				data: {
					id: "m-1",
					tenantId: TENANT,
					userId: USER,
					roleId: "role-1",
					role: "CASHIER",
					status: "ACTIVE",
					locationScopes: { create: [{ scopeType: "SELECTED", locationId: STORE }] },
				},
			},
		]);
	});

	it("keeps a load-test user to the load-test tenant", async () => {
		prisma
			.answer("user.findFirst", { isLoadTestUser: true })
			.answer("tenant.findFirst", { isLoadTest: true }, { isLoadTest: false }, null)
			.answer("role.findFirst", { id: "role-1" });
		const grant = (): Membership => Membership.owner("m-1", TENANT, USER, NOW);

		await repository.add(grant(), "dup");
		await expect(repository.add(grant(), "dup")).rejects.toBeInstanceOf(LoadTestUserConfinedError);
		await expect(repository.add(grant(), "dup")).rejects.toBeInstanceOf(LoadTestUserConfinedError);
	});

	it("reports a concurrent duplicate membership with the caller's message", async () => {
		prisma
			.answer("role.findFirst", { id: "role-1" })
			.rejectWith("membership.create", new Prisma.PrismaClientKnownRequestError("duplicate", { code: "P2002", clientVersion: "test" }));

		await expect(repository.add(Membership.owner("m-1", TENANT, USER, NOW), "Already a member")).rejects.toThrow(new AlreadyMemberError("Already a member"));
	});

	it("saves a rename, a store removal and leaving, then reads the row back", async () => {
		prisma.answer("membership.updateMany", { count: 1 }).answer("membership.findFirstOrThrow", row);
		const member = Membership.rehydrate({
			...row,
			scopeRows: [
				{ scopeType: "SELECTED", locationId: STORE },
				{ scopeType: "SELECTED", locationId: "other" },
			],
		});
		member.rename("Ann", NOW);
		member.removeFromLocation(STORE, false, "manager", NOW);
		member.leave(NOW);

		await expect(repository.save(member)).resolves.toMatchObject({ id: "m-1", scopeRows: [{ locationId: STORE }] });

		expect(prisma.argsOf("membership.update")).toEqual([{ where: { id: "m-1" }, data: { displayName: "Ann", updatedAt: BigInt(NOW) } }]);
		expect(prisma.argsOf("membershipLocationScope.updateMany")).toEqual([
			{
				where: { membershipId: "m-1", locationId: STORE, scopeType: "SELECTED", isDeleted: false },
				data: { isDeleted: true, deletedAt: NOW, deletedBy: "manager", updatedAt: NOW },
			},
			{ where: { membershipId: "m-1", isDeleted: false }, data: { isDeleted: true, deletedAt: NOW, deletedBy: USER, updatedAt: NOW } },
		]);
	});

	it("reports leaving a membership someone else already removed", async () => {
		const member = Membership.rehydrate({ ...row, scopeRows: [] });
		member.leave(NOW);

		await expect(repository.save(member)).rejects.toBeInstanceOf(ConcurrentModificationError);
	});
});
