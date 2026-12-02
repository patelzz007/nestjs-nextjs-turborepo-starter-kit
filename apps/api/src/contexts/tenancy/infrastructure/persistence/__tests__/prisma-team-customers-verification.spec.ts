import type { Membership, MembershipLocationScope } from "@prisma/client";
import { epochMs, maskEmailAddress, TenantMemberInviteListQuerySchema, TenantMemberListQuerySchema } from "@workspace/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { interpolatedSql, RecordingPrisma } from "../../../../../../e2e/support/recording-prisma";
import { ConcurrentModificationError } from "../../../../../platform/infrastructure/persistence/persistence.errors";
import { PrismaReadExecutor } from "../../../../../platform/infrastructure/unit-of-work/prisma-read-executor";
import { userActor } from "../../../application/__tests__/fakes/tenancy-store.fakes";
import { MerchantVerification } from "../../../domain/aggregates/merchant-verification.aggregate";
import type { KybEvidenceFile } from "../../../domain/policies/kyb-evidence.policy";
import { PrismaMerchantVerificationRepository } from "../prisma-merchant-verification.repository";
import { buildInviteListOrder, buildMemberListOrder, buildMemberListWhere, PrismaTeamReadRepository } from "../prisma-team.read-repository";
import { mapMembershipLocationScope } from "../tenant-membership.mapper";
import { TransactionTenantCustomerLinks } from "../transaction-tenant-customer-links";

const NOW = epochMs(1_800_000_000_000);
const TENANT = "33333333-3333-4333-8333-333333333333";
const OWNER = "11111111-1111-4111-8111-111111111111";
const MEMBER = "22222222-2222-4222-8222-222222222222";
const FILE = "55555555-5555-4555-8555-555555555555";
const ACTOR = userActor(OWNER, TENANT);

describe("team list queries", () => {
	it("scopes members to the tenant with a role filter, and sorts members and invites", () => {
		expect(buildMemberListWhere(TENANT, TenantMemberListQuerySchema.parse({ filter: { role: { eq: "CASHIER" } } }))).toEqual({
			AND: [{ tenantId: TENANT, isDeleted: false }, { role: { equals: "CASHIER" } }],
		});
		expect(buildMemberListOrder(TenantMemberListQuerySchema.parse({ sort: "-role,createdAt" })).orderBy).toEqual([{ role: "desc" }, { createdAt: "asc" }, { id: "asc" }]);
		expect(buildInviteListOrder(TenantMemberInviteListQuerySchema.parse({ sort: "expiresAt,-createdAt" })).orderBy).toEqual([
			{ expiresAt: "asc" },
			{ createdAt: "desc" },
			{ id: "desc" },
		]);
	});
});

describe("mapMembershipLocationScope", () => {
	const scope = (scopeType: "ALL_LOCATIONS" | "SELECTED", locationId: string | null): MembershipLocationScope => ({
		id: `${scopeType}-${String(locationId)}`,
		tenantId: TENANT,
		membershipId: "m-1",
		scopeType,
		locationId,
		roleId: null,
		createdAt: BigInt(NOW),
		createdBy: null,
		updatedAt: BigInt(NOW),
		updatedBy: null,
		isDeleted: false,
		deletedAt: null,
		deletedBy: null,
	});
	const membership = (locationScopes: readonly MembershipLocationScope[]): Membership & { readonly locationScopes: readonly MembershipLocationScope[] } => ({
		id: "m-1",
		tenantId: TENANT,
		userId: MEMBER,
		roleId: "role-1",
		role: "CASHIER",
		status: "ACTIVE",
		displayName: null,
		createdAt: BigInt(NOW),
		createdBy: null,
		updatedAt: BigInt(NOW),
		updatedBy: null,
		isDeleted: false,
		deletedAt: null,
		deletedBy: null,
		locationScopes,
	});

	it("grants every store only through an ALL_LOCATIONS row with no SELECTED row, and lists selected stores", () => {
		expect(mapMembershipLocationScope(membership([scope("ALL_LOCATIONS", null)]))).toEqual({ locationScopeType: "ALL_LOCATIONS", locationIds: [] });
		expect(mapMembershipLocationScope(membership([scope("ALL_LOCATIONS", null), scope("SELECTED", "loc-1"), scope("SELECTED", null)]))).toEqual({
			locationScopeType: "SELECTED",
			locationIds: ["loc-1"],
		});
		expect(mapMembershipLocationScope(membership([]))).toEqual({ locationScopeType: "SELECTED", locationIds: [] });
	});
});

describe("PrismaTeamReadRepository", () => {
	const prisma = new RecordingPrisma();
	const transactions = prisma.transactions();
	const repository = new PrismaTeamReadRepository(new PrismaReadExecutor(transactions), transactions);
	const membership = (id: string, userId: string, createdAt: number): object => ({
		id,
		tenantId: TENANT,
		userId,
		role: "OWNER",
		status: "ACTIVE",
		displayName: null,
		locationScopes: [],
		createdAt: BigInt(createdAt),
		updatedAt: BigInt(createdAt),
	});
	const invite = {
		id: "inv-1",
		email: "ann@example.com",
		intendedRole: "CASHIER",
		locationScopeType: "SELECTED",
		locationScopes: [{ locationId: "loc-1", location: { id: "loc-1", name: "Kopi" } }],
		status: "PENDING",
		createdByAdmin: { id: OWNER, fullName: "Owner" },
		tenant: { id: TENANT, slug: "kopi", displayName: "Kopi" },
		expiresAt: BigInt(NOW),
		createdAt: BigInt(NOW),
	};

	beforeEach(() => {
		prisma.reset();
	});

	it("lists members with their names and emails, leaving out one whose account is gone, after a cursor too", async () => {
		prisma
			.answer("membership.count", 3)
			.answer("membership.findMany", [membership("m-1", OWNER, NOW), membership("m-2", MEMBER, NOW + 1)])
			.answer("user.findMany", [{ id: OWNER, email: "owner@example.com", fullName: "Owner" }]);

		const first = await repository.listMembers(ACTOR, TENANT, TenantMemberListQuerySchema.parse({ limit: 2 }));
		prisma.reset();
		prisma
			.answer("membership.count", 1)
			.answer("membership.findMany", [membership("m-3", MEMBER, NOW + 2)])
			.answer("user.findMany", []);
		const next = await repository.listMembers(ACTOR, TENANT, TenantMemberListQuerySchema.parse({ limit: 2, cursor: first.nextCursor }));

		expect(first.items).toMatchObject([{ userId: OWNER, email: "owner@example.com" }]);
		expect(next.items).toEqual([]);
		expect(prisma.argsOf("user.findMany")).toEqual([{ where: { id: { in: [MEMBER] }, isDeleted: false }, select: { id: true, email: true, fullName: true } }]);
		expect(prisma.argsOf("membership.findMany")).toMatchObject([{ where: { AND: [{}, { OR: [{}, {}] }] } }]);
	});

	it("lists pending invites with who sent them, after a cursor too", async () => {
		prisma.answer("tenantInvitation.count", 2).answer("tenantInvitation.findMany", [invite]);

		const first = await repository.listPendingInvites(ACTOR, TENANT, TenantMemberInviteListQuerySchema.parse({ limit: 1 }));
		prisma.reset();
		prisma.answer("tenantInvitation.count", 1).answer("tenantInvitation.findMany", [{ ...invite, id: "inv-2" }]);
		const next = await repository.listPendingInvites(ACTOR, TENANT, TenantMemberInviteListQuerySchema.parse({ limit: 1, cursor: first.nextCursor }));

		expect(first.items).toEqual([
			{
				id: "inv-1",
				tenantId: TENANT,
				email: "ann@example.com",
				intendedRole: "CASHIER",
				locationScopeType: "SELECTED",
				locationIds: ["loc-1"],
				status: "PENDING",
				invitedByUserId: OWNER,
				invitedByName: "Owner",
				expiresAt: NOW,
				createdAt: NOW,
			},
		]);
		expect(next.items).toMatchObject([{ id: "inv-2" }]);
	});

	it("previews a pending invite by token, with or without its tenant", async () => {
		prisma.answer("tenantInvitation.findFirst", invite, { ...invite, tenant: null }, null);

		await expect(repository.findPendingInvitePreview("hash")).resolves.toEqual({
			email: "ann@example.com",
			tenant: { slug: "kopi", displayName: "Kopi" },
			intendedRole: "CASHIER",
			locationScopeType: "SELECTED",
			locations: [{ id: "loc-1", name: "Kopi" }],
			expiresAt: NOW,
		});
		await expect(repository.findPendingInvitePreview("hash")).resolves.toMatchObject({ tenant: null });
		await expect(repository.findPendingInvitePreview("hash")).resolves.toBeNull();
	});
});

describe("TransactionTenantCustomerLinks", () => {
	const prisma = new RecordingPrisma();
	const links = new TransactionTenantCustomerLinks(prisma.client);
	const summary = { userId: MEMBER, fullName: "Ann", email: "ann@example.com", lastClaimedAt: String(NOW), claimCount: 2 };

	beforeEach(() => {
		prisma.reset();
	});

	it("records a claim as one upsert and a redemption on the live link", async () => {
		await links.recordClaim(TENANT, MEMBER, NOW);
		await links.recordRedemption(TENANT, MEMBER, NOW);

		expect(prisma.argsOf("tenantCustomer.upsert")).toEqual([
			{
				where: { tenantId_userId: { tenantId: TENANT, userId: MEMBER } },
				create: { tenantId: TENANT, userId: MEMBER, firstClaimedAt: BigInt(NOW), lastClaimedAt: BigInt(NOW), claimCount: 1 },
				update: { lastClaimedAt: BigInt(NOW), claimCount: { increment: 1 }, leftAt: null, updatedAt: BigInt(NOW) },
			},
		]);
		expect(prisma.argsOf("tenantCustomer.updateMany")).toEqual([
			{ where: { tenantId: TENANT, userId: MEMBER, isDeleted: false }, data: { lastRedeemedAt: BigInt(NOW), updatedAt: BigInt(NOW) } },
		]);
	});

	it("names which of some people are customers, once each", async () => {
		prisma.answer("tenantCustomer.findMany", [{ userId: MEMBER }]);

		await expect(links.customersAmong(TENANT, [])).resolves.toEqual([]);
		await expect(links.customersAmong(TENANT, [MEMBER, MEMBER, OWNER])).resolves.toEqual([MEMBER]);
		expect(prisma.argsOf("tenantCustomer.findMany")).toEqual([{ where: { tenantId: TENANT, isDeleted: false, userId: { in: [MEMBER, OWNER] } }, select: { userId: true } }]);
	});

	it("summarizes customers in the order asked, masking emails", async () => {
		prisma.answer("$queryRaw", [summary, { ...summary, userId: OWNER, email: null }]);

		await expect(links.summaries(TENANT, [])).resolves.toEqual([]);
		await expect(links.summaries(TENANT, [OWNER, "unknown", MEMBER])).resolves.toMatchObject([
			{ userId: OWNER, maskedEmail: null },
			{ userId: MEMBER, maskedEmail: maskEmailAddress("ann@example.com"), lastClaimedAt: NOW, claimCount: 2 },
		]);
	});

	it("pages customers by claims or by last claim, searching names and emails", async () => {
		prisma.answer("$queryRaw", [summary], [{ n: 1 }], [], [{ n: 0 }], [], [{ n: 0 }]);

		await expect(links.page(TENANT, { search: "ann", sortField: "claimCount", descending: true, page: 2, limit: 10 })).resolves.toMatchObject({
			total: 1,
			items: [{ userId: MEMBER }],
		});
		await links.page(TENANT, { search: null, sortField: "lastClaimedAt", descending: false, page: 1, limit: 10 });
		await links.page(TENANT, { search: "", sortField: "lastClaimedAt", descending: false, page: 1, limit: 10 });

		const [[searchedSql = "", ...searchedOrder] = [], , [unsearchedSql = "", ...unsearchedOrder] = [], , empty] = prisma.callsTo("$queryRaw").map(interpolatedSql);
		expect(searchedSql).toContain("ILIKE");
		expect(searchedOrder).toEqual(['"claimCount"', "DESC", "DESC"]);
		expect(unsearchedSql).not.toContain("ILIKE");
		expect(unsearchedOrder).toEqual(['"lastClaimedAtValue"', "ASC", "ASC"]);
		expect(empty).toEqual([unsearchedSql, ...unsearchedOrder]);
		expect(prisma.firstCall("$queryRaw").slice(-2)).toEqual([10, 10]);
	});
});

describe("PrismaMerchantVerificationRepository", () => {
	const prisma = new RecordingPrisma();
	const repository = new PrismaMerchantVerificationRepository(prisma.client);
	const clean: KybEvidenceFile = { id: FILE, category: "MERCHANT_KYB", tenantId: TENANT, uploadedById: OWNER, status: "READY", scanStatus: "CLEAN" };
	const application = { legalName: "Kopi Sdn Bhd", addressText: "1 Jalan", contactPhone: "+60123456789", kybFields: { ssm: "1" }, category: null };

	beforeEach(() => {
		prisma.reset();
		prisma.answer("tenantMerchantProfile.updateMany", { count: 1 });
		vi.useFakeTimers({ now: NOW });
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it("locks and loads the merchant's review, and lists its active evidence in upload order", async () => {
		prisma.answer("tenantMerchantProfile.findFirst", { tenantId: TENANT, kybStatus: "PENDING" }, null).answer("tenantKybFile.findMany", [{ fileId: FILE }]);

		await expect(repository.getForUpdate(TENANT)).resolves.toMatchObject({ tenantId: TENANT, currentStatus: "PENDING" });
		await expect(repository.getForUpdate(TENANT)).resolves.toBeNull();
		await expect(repository.activeEvidenceFileIds(TENANT)).resolves.toEqual([FILE]);
		expect(prisma.sqlOf("$queryRaw").every((sql) => sql.endsWith("FOR UPDATE"))).toBe(true);
	});

	it("saves a submission: the details and status by compare-and-set, then the new evidence over the old", async () => {
		const verification = MerchantVerification.rehydrate({ tenantId: TENANT, kybStatus: "ACTION_REQUIRED" });
		verification.submit({ ...application, category: "F&B" }, [FILE], [clean], NOW);

		await repository.save(verification);

		expect(prisma.argsOf("tenantMerchantProfile.updateMany")).toEqual([
			{
				where: { tenantId: TENANT, kybStatus: "ACTION_REQUIRED" },
				data: {
					kybStatus: "PENDING",
					legalName: "Kopi Sdn Bhd",
					addressText: "1 Jalan",
					contactPhone: "+60123456789",
					category: "F&B",
					kybFields: { ssm: "1" },
					updatedAt: BigInt(NOW),
				},
			},
		]);
		expect(prisma.argsOf("tenantKybFile.updateMany")).toEqual([
			{ where: { tenantId: TENANT, isActive: true, isDeleted: false }, data: { isActive: false, updatedAt: BigInt(NOW) } },
		]);
		expect(prisma.argsOf("tenantKybFile.create")).toMatchObject([{ data: { tenantId: TENANT, fileId: FILE, isActive: true } }]);
	});

	it("saves an application without a category, and a decision with its own fields", async () => {
		const applied = MerchantVerification.rehydrate({ tenantId: TENANT, kybStatus: "PENDING" });
		applied.applyOnboardingApplication(application, NOW);
		const decided = MerchantVerification.rehydrate({ tenantId: TENANT, kybStatus: "PENDING" });
		decided.decide("APPROVED", null, { reviewed: true }, NOW);
		const plain = MerchantVerification.rehydrate({ tenantId: TENANT, kybStatus: "PENDING" });
		plain.decide("REJECTED", "blurry", null, NOW);

		await repository.save(applied);
		await repository.save(decided);
		await repository.save(plain);

		const [onboarding, approval, rejection] = prisma.argsOf("tenantMerchantProfile.updateMany");
		expect(onboarding).not.toHaveProperty("data.category");
		expect(approval).toEqual({ where: { tenantId: TENANT, kybStatus: "PENDING" }, data: { kybStatus: "APPROVED", kybFields: { reviewed: true }, updatedAt: BigInt(NOW) } });
		expect(rejection).toEqual({ where: { tenantId: TENANT, kybStatus: "PENDING" }, data: { kybStatus: "REJECTED", updatedAt: BigInt(NOW) } });
	});

	it("writes nothing for an unchanged review, and only evidence for onboarding evidence", async () => {
		await repository.save(MerchantVerification.rehydrate({ tenantId: TENANT, kybStatus: "PENDING" }));
		const evidence = MerchantVerification.rehydrate({ tenantId: TENANT, kybStatus: "PENDING" });
		evidence.submitOnboardingEvidence([FILE], [clean], NOW);

		await repository.save(evidence);

		expect(prisma.operations()).toEqual(["tenantKybFile.updateMany", "tenantKybFile.create"]);
	});

	it("reports a review someone else changed first", async () => {
		prisma.answer("tenantMerchantProfile.updateMany", { count: 0 });
		const decided = MerchantVerification.rehydrate({ tenantId: TENANT, kybStatus: "PENDING" });
		decided.decide("APPROVED", null, null, NOW);

		await expect(repository.save(decided)).rejects.toBeInstanceOf(ConcurrentModificationError);
	});
});
