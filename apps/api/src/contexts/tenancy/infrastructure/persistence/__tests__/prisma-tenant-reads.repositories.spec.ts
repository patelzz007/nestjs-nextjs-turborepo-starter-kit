import { epochMs, ownMembershipListQuery } from "@workspace/shared";
import { beforeEach, describe, expect, it } from "vitest";

import { RecordingPrisma } from "../../../../../../e2e/support/recording-prisma";
import { createTestTypedConfig } from "../../../../../../e2e/support/test-api-env";
import { PublicUrlResolver } from "../../../../../config/public-url.resolver";
import { PrismaOwnMembershipsReadRepository } from "../prisma-own-memberships.read-repository";
import { TenantFileScopeFactory } from "../prisma-tenant-file-bindings";
import { PrismaTenantLifecycleReadRepository } from "../prisma-tenant-lifecycle.read-repository";
import { PrismaTenantReadRepository } from "../prisma-tenant-read.repository";

const NOW = epochMs(1_800_000_000_000);
const LATER = epochMs(1_800_000_060_000);
const TENANT = "33333333-3333-4333-8333-333333333333";
const USER = "11111111-1111-4111-8111-111111111111";
const ADMIN = "22222222-2222-4222-8222-222222222222";
const FILE = "44444444-4444-4444-8444-444444444444";

describe("PrismaOwnMembershipsReadRepository", () => {
	const prisma = new RecordingPrisma();
	const repository = new PrismaOwnMembershipsReadRepository(prisma.transactions());
	const row = {
		id: "m-1",
		tenantId: TENANT,
		role: "OWNER",
		createdAt: BigInt(NOW),
		tenant: { slug: "brew", displayName: "Brew", lifecycleState: "ACTIVE", merchantProfile: { kybStatus: "APPROVED" } },
	};

	beforeEach(() => {
		prisma.reset();
	});

	it("lists the caller's memberships, a tenant without a merchant profile reading as PENDING", async () => {
		prisma.answer("membership.count", 2).answer("membership.findMany", [row]);
		const first = await repository.list(USER, ownMembershipListQuery.schema.parse({ limit: 1 }));
		prisma.reset();
		prisma.answer("membership.count", 1).answer("membership.findMany", [{ ...row, id: "m-2", tenant: { ...row.tenant, merchantProfile: null } }]);

		const next = await repository.list(USER, ownMembershipListQuery.schema.parse({ limit: 1, cursor: first.nextCursor, search: "bre" }));

		expect(first.items).toEqual([
			{ tenantId: TENANT, tenantSlug: "brew", displayName: "Brew", role: "OWNER", kybStatus: "APPROVED", lifecycleState: "ACTIVE", createdAt: NOW },
		]);
		expect(next.items).toMatchObject([{ kybStatus: "PENDING" }]);
		expect(prisma.argsOf("membership.findMany")).toMatchObject([
			{
				where: {
					AND: [
						{
							userId: USER,
							status: "ACTIVE",
							tenant: { isDeleted: false, OR: [{ displayName: { contains: "bre", mode: "insensitive" } }, { slug: { contains: "bre", mode: "insensitive" } }] },
						},
						{ OR: [{}, {}] },
					],
				},
			},
		]);
	});

	it("orders by the tenant's name when asked", async () => {
		await repository.list(USER, ownMembershipListQuery.schema.parse({ sort: "-displayName" }));

		expect(prisma.argsOf("membership.findMany")).toMatchObject([{ orderBy: [{ tenant: { displayName: "desc" } }, { id: "desc" }] }]);
	});
});

describe("TenantFileScopeFactory", () => {
	const prisma = new RecordingPrisma();
	const { tenantFiles } = new TenantFileScopeFactory().create(prisma.client);

	beforeEach(() => {
		prisma.reset();
	});

	it("binds a store asset, reviving a released slot", async () => {
		await tenantFiles.bindStoreAsset(TENANT, "LOGO", FILE, NOW);

		expect(prisma.argsOf("tenantAsset.upsert")).toMatchObject([
			{
				where: { tenantId_assetType: { tenantId: TENANT, assetType: "LOGO" } },
				create: { tenantId: TENANT, assetType: "LOGO", fileId: FILE },
				update: { fileId: FILE, isDeleted: false, deletedAt: null, deletedBy: null, updatedAt: BigInt(NOW) },
			},
		]);
	});

	it("soft-deletes the asset and the KYB links of a deleted file", async () => {
		await tenantFiles.releaseStoreAsset(FILE, ADMIN, NOW);
		await tenantFiles.releaseKybEvidence(FILE, ADMIN, NOW);

		const deleted = { isDeleted: true, deletedAt: BigInt(NOW), deletedBy: ADMIN, updatedAt: BigInt(NOW) };
		expect(prisma.argsOf("tenantAsset.updateMany")).toEqual([{ where: { fileId: FILE, isDeleted: false }, data: deleted }]);
		expect(prisma.argsOf("tenantKybFile.updateMany")).toEqual([{ where: { fileId: FILE, isDeleted: false }, data: { ...deleted, isActive: false } }]);
	});

	it("knows whether a file is KYB evidence", async () => {
		prisma.answer("tenantKybFile.findFirst", { id: "k-1" }, null);

		await expect(tenantFiles.isKybEvidence(FILE)).resolves.toBe(true);
		await expect(tenantFiles.isKybEvidence(FILE)).resolves.toBe(false);
	});
});

describe("PrismaTenantLifecycleReadRepository", () => {
	const prisma = new RecordingPrisma();
	const repository = new PrismaTenantLifecycleReadRepository(prisma.transactions());
	const APPEAL = "55555555-5555-4555-8555-555555555555";
	const EARLIER_APPEAL = "66666666-6666-4666-8666-666666666666";
	const appeal = {
		id: APPEAL,
		status: "PENDING",
		message: "Please",
		createdAt: BigInt(NOW),
		reviewedAt: null,
		reviewNote: null,
		submittedBy: { id: USER, fullName: "Owner" },
	};

	function tenant(lifecycleState: string, toState: string | null): Record<string, string | bigint | null | readonly object[]> {
		return {
			id: TENANT,
			lifecycleState,
			deletionGraceEndsAt: null,
			lifecycleEvents: toState === null ? [] : [{ toState, reason: "policy", createdAt: BigInt(NOW) }],
			suspensionAppeals: [],
		};
	}

	beforeEach(() => {
		prisma.reset();
	});

	it("resolves a member's tenant by slug, and by id for a uuid route key", async () => {
		prisma.answer("tenant.findFirst", { id: TENANT }, null);

		await expect(repository.findMemberTenantId("brew", USER)).resolves.toBe(TENANT);
		await expect(repository.findMemberTenantId(TENANT, USER)).resolves.toBeNull();

		expect(prisma.argsOf("tenant.findFirst")).toMatchObject([
			{ where: { OR: [{ slug: "brew" }, { slugHistory: { some: { slug: "brew" } } }] } },
			{ where: { OR: [{ slug: TENANT }, { slugHistory: { some: { slug: TENANT } } }, { id: TENANT }] } },
		]);
	});

	it("reads nothing for a missing tenant", async () => {
		await expect(repository.findLifecycle(TENANT)).resolves.toBeNull();
	});

	it("explains a suspension with its appeals", async () => {
		prisma.answer("tenant.findFirst", {
			...tenant("SUSPENDED", "SUSPENDED"),
			deletionGraceEndsAt: BigInt(LATER),
			suspensionAppeals: [appeal, { ...appeal, id: EARLIER_APPEAL, status: "REJECTED", reviewedAt: BigInt(LATER), reviewNote: "no" }],
		});

		await expect(repository.findLifecycle(TENANT)).resolves.toEqual({
			tenantId: TENANT,
			lifecycleState: "SUSPENDED",
			deletionGraceEndsAt: LATER,
			suspension: { suspendedAt: NOW, reason: "policy" },
			ban: null,
			appeals: [
				{ id: APPEAL, status: "PENDING", message: "Please", submittedBy: { id: USER, fullName: "Owner" }, createdAt: NOW, reviewedAt: null, reviewNote: null },
				{ id: EARLIER_APPEAL, status: "REJECTED", message: "Please", submittedBy: { id: USER, fullName: "Owner" }, createdAt: NOW, reviewedAt: LATER, reviewNote: "no" },
			],
		});
	});

	it("explains a ban, and nothing once the tenant left the state", async () => {
		prisma.answer("tenant.findFirst", tenant("BANNED", "BANNED"), tenant("ACTIVE", "SUSPENDED"), tenant("ACTIVE", null));

		await expect(repository.findLifecycle(TENANT)).resolves.toMatchObject({ suspension: null, ban: { bannedAt: NOW, reason: "policy" } });
		await expect(repository.findLifecycle(TENANT)).resolves.toMatchObject({ suspension: null, ban: null });
		await expect(repository.findLifecycle(TENANT)).resolves.toMatchObject({ suspension: null, ban: null, appeals: [] });
	});
});

describe("PrismaTenantReadRepository", () => {
	const prisma = new RecordingPrisma();
	const repository = new PrismaTenantReadRepository(prisma.transactions(), new PublicUrlResolver(createTestTypedConfig()));
	const logo = { fileId: FILE, file: { publicPath: "https://cdn.example.com/logo.png", variants: [] } };

	beforeEach(() => {
		prisma.reset();
	});

	it("reads nothing for no tenants", async () => {
		await expect(repository.getDisplayData([])).resolves.toEqual(new Map());
		expect(prisma.operations()).toEqual([]);
	});

	it("reads each tenant once with its logo", async () => {
		prisma.answer("tenant.findMany", [
			{ id: TENANT, slug: "brew", displayName: "Brew", timeZone: "Europe/London", assets: [logo] },
			{ id: USER, slug: "bean", displayName: "Bean", timeZone: "UTC", assets: [] },
		]);

		const data = await repository.getDisplayData([TENANT, TENANT, USER]);

		expect(data.get(TENANT)).toEqual({
			tenantId: TENANT,
			slug: "brew",
			displayName: "Brew",
			timeZone: "Europe/London",
			logo: { fileId: FILE, url: "https://cdn.example.com/logo.png", sources: [] },
		});
		expect(data.get(USER)).toMatchObject({ logo: null });
		expect(prisma.argsOf("tenant.findMany")).toMatchObject([{ where: { id: { in: [TENANT, USER] }, isDeleted: false } }]);
	});

	it("lists the active owners", async () => {
		prisma.answer("membership.findMany", [{ userId: USER }]);

		await expect(repository.listOwnerUserIds(TENANT)).resolves.toEqual([USER]);
		expect(prisma.argsOf("membership.findMany")).toEqual([{ where: { tenantId: TENANT, role: "OWNER", status: "ACTIVE", isDeleted: false }, select: { userId: true } }]);
	});
});
