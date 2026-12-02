import { AdminLocationRequestListQuerySchema, AdminMerchantListQuerySchema, epochMs } from "@workspace/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { RecordingPrisma } from "../../../../../../e2e/support/recording-prisma";
import { PrismaReadExecutor } from "../../../../../platform/infrastructure/unit-of-work/prisma-read-executor";
import { userActor } from "../../../application/__tests__/fakes/tenancy-store.fakes";
import type { KybFileAccessPort, KybFileDescriptor } from "../../../application/ports/kyb-files.port";
import { merchantStatusOf } from "../merchant-admin.mapper";
import { PrismaKybReadRepository } from "../prisma-kyb.read-repository";
import {
	buildAdminLocationRequestListOrder,
	buildAdminMerchantListOrder,
	buildAdminMerchantListWhere,
	PrismaMerchantAdminReadRepository,
} from "../prisma-merchant-admin.read-repository";

const NOW = 1_800_000_000_000;
const TENANT = "33333333-3333-4333-8333-333333333333";
const OWNER = "11111111-1111-4111-8111-111111111111";
const FILE = "55555555-5555-4555-8555-555555555555";
const ACTOR = userActor(OWNER, TENANT);

function descriptor(id: string): KybFileDescriptor {
	return {
		id,
		category: "MERCHANT_KYB",
		tenantId: TENANT,
		uploadedById: OWNER,
		status: "READY",
		scanStatus: "CLEAN",
		originalName: "ssm.pdf",
		mimeType: "application/pdf",
		sizeBytes: 10,
		createdAt: epochMs(NOW),
	};
}

function files(described: readonly KybFileDescriptor[]): KybFileAccessPort {
	return {
		describe: vi.fn<KybFileAccessPort["describe"]>().mockResolvedValue(described),
		createDownloadUrl: vi.fn<KybFileAccessPort["createDownloadUrl"]>(),
		createUploadUrl: vi.fn<KybFileAccessPort["createUploadUrl"]>(),
		completeUpload: vi.fn<KybFileAccessPort["completeUpload"]>(),
	};
}

const PROFILE = {
	legalName: "Kopi Sdn Bhd",
	category: "F&B",
	addressText: "1 Jalan",
	city: "KUALA_LUMPUR",
	kybStatus: "PENDING",
	contactEmail: "owner@kopi.example",
	contactPhone: null,
	kybFields: { ssm: "123" },
};

const STORE_ROW = {
	id: "loc-1",
	tenantId: TENANT,
	name: "Kopi",
	code: "kopi",
	addressText: "1 Jalan",
	city: null,
	contactPhone: null,
	status: "ACTIVE",
	rejectionReason: null,
	isPrimary: true,
	requestedByUserId: null,
	reviewedByUserId: null,
	reviewedAt: null,
	createdAt: BigInt(NOW),
	updatedAt: BigInt(NOW),
};

function tenantRow(overrides: object = {}): object {
	return {
		id: TENANT,
		slug: "kopi",
		displayName: "Kopi",
		lifecycleState: "ACTIVE",
		createdAt: BigInt(NOW),
		updatedAt: BigInt(NOW),
		isDeleted: false,
		deletedAt: null,
		merchantProfile: PROFILE,
		...overrides,
	};
}

describe("merchant admin mapper", () => {
	it("shows each lifecycle state as the merchant status", () => {
		expect(merchantStatusOf("ACTIVE")).toBe("ACTIVE");
		expect(merchantStatusOf("SUSPENDED")).toBe("SUSPENDED");
		expect(merchantStatusOf("BANNED")).toBe("BANNED");
		expect(merchantStatusOf("PROVISIONING")).toBe("ONBOARDING");
	});
});

describe("PrismaKybReadRepository", () => {
	const prisma = new RecordingPrisma();

	beforeEach(() => {
		prisma.reset();
	});

	function repository(described: readonly KybFileDescriptor[] = [descriptor(FILE)]): PrismaKybReadRepository {
		const transactions = prisma.transactions();
		return new PrismaKybReadRepository(new PrismaReadExecutor(transactions), transactions, files(described));
	}

	it("reads a merchant's KYB profile with its active evidence in upload order", async () => {
		prisma.answer("tenant.findUnique", tenantRow()).answer("tenantKybFile.findMany", [{ fileId: FILE }, { fileId: "gone" }]);

		const profile = await repository().getProfile(ACTOR, TENANT);

		expect(profile).toMatchObject({ tenantId: TENANT, businessName: "Kopi", kybFields: { ssm: "123" }, status: "ACTIVE", documents: [{ id: FILE, fileName: "ssm.pdf" }] });
		expect(profile?.documents).toHaveLength(1);
	});

	it("drops KYB fields that are not an object, and has no profile without a merchant profile", async () => {
		prisma.answer(
			"tenant.findUnique",
			tenantRow({ merchantProfile: { ...PROFILE, kybFields: ["not", "an", "object"] } }),
			tenantRow({ merchantProfile: { ...PROFILE, kybFields: null } }),
			tenantRow({ merchantProfile: null }),
			null,
		);

		await expect(repository().getProfile(ACTOR, TENANT)).resolves.toMatchObject({ kybFields: null });
		await expect(repository().getProfile(ACTOR, TENANT)).resolves.toMatchObject({ kybFields: null });
		await expect(repository().getProfile(ACTOR, TENANT)).resolves.toBeNull();
		await expect(repository().getProfile(ACTOR, TENANT)).resolves.toBeNull();
	});

	it("finds one active evidence file as a member, or across tenants as an admin", async () => {
		prisma.answer("tenantKybFile.findFirst", { fileId: FILE }, { fileId: FILE }, null);

		await expect(repository().findActiveEvidence(ACTOR, TENANT, FILE, "member")).resolves.toMatchObject({ id: FILE });
		await expect(repository([]).findActiveEvidence(ACTOR, TENANT, FILE, "admin")).resolves.toBeNull();
		await expect(repository().findActiveEvidence(ACTOR, TENANT, FILE, "admin")).resolves.toBeNull();
		expect(prisma.sqlOf("$executeRaw").join("")).toContain("set_config");
	});

	it("resolves an onboarding invite by token with its tenant's city", async () => {
		const invite = {
			id: "inv-1",
			email: "owner@kopi.example",
			status: "ACCEPTED",
			expiresAt: BigInt(NOW),
			acceptedByUserId: OWNER,
			acceptedAt: BigInt(NOW),
			documentsSubmittedAt: BigInt(NOW),
			tenant: { id: TENANT, slug: "kopi", displayName: "Kopi", merchantProfile: { city: "KUALA_LUMPUR" } },
		};
		prisma.answer(
			"tenantInvitation.findFirst",
			invite,
			{ ...invite, acceptedAt: null, documentsSubmittedAt: null },
			{ ...invite, tenant: { ...invite.tenant, merchantProfile: null } },
			{ ...invite, tenant: null },
			null,
		);

		await expect(repository().findOnboardingInvite("hash", ["ACCEPTED"])).resolves.toMatchObject({
			tenantSlug: "kopi",
			city: "KUALA_LUMPUR",
			acceptedAt: NOW,
			documentsSubmittedAt: NOW,
		});
		await expect(repository().findOnboardingInvite("hash", ["PENDING"])).resolves.toMatchObject({ acceptedAt: null, documentsSubmittedAt: null });
		await expect(repository().findOnboardingInvite("hash", ["PENDING"])).resolves.toBeNull();
		await expect(repository().findOnboardingInvite("hash", ["PENDING"])).resolves.toBeNull();
		await expect(repository().findOnboardingInvite("hash", ["PENDING"])).resolves.toBeNull();
		expect(prisma.firstCall("tenantInvitation.findFirst")).toMatchObject([{ where: { tokenHash: "hash", status: { in: ["ACCEPTED"] }, kind: "PLATFORM_ONBOARDING" } }]);
	});
});

describe("admin merchant list query", () => {
	it("filters by city, KYB status, merchant status and search", () => {
		const where = buildAdminMerchantListWhere(
			AdminMerchantListQuerySchema.parse({
				filter: { city: { eq: "KUALA_LUMPUR" }, kybStatus: { in: "PENDING,APPROVED" }, status: { in: "ONBOARDING,BANNED" } },
				search: "kopi",
			}),
		);

		expect(where).toMatchObject({
			AND: [
				{ isDeleted: false, merchantProfile: { isNot: null } },
				{ merchantProfile: { is: { city: { equals: "KUALA_LUMPUR" } } } },
				{ merchantProfile: { is: { kybStatus: { in: ["PENDING", "APPROVED"] } } } },
				{ lifecycleState: { in: ["PROVISIONING", "BANNED"] } },
				{ OR: [{ displayName: { contains: "kopi" } }, { slug: { contains: "kopi" } }, { merchantProfile: { is: { legalName: { contains: "kopi" } } } }] },
			],
		});
		expect(buildAdminMerchantListWhere(AdminMerchantListQuerySchema.parse({ filter: { status: { eq: "SUSPENDED" } } }))).toEqual({
			AND: [{ isDeleted: false, merchantProfile: { isNot: null } }, { lifecycleState: { equals: "SUSPENDED" } }],
		});
	});

	it("sorts merchants and location requests by their own columns", () => {
		expect(buildAdminMerchantListOrder(AdminMerchantListQuerySchema.parse({ sort: "displayName" })).orderBy).toEqual([{ displayName: "asc" }, { id: "asc" }]);
		expect(buildAdminMerchantListOrder(AdminMerchantListQuerySchema.parse({ sort: "-createdAt" })).orderBy).toEqual([{ createdAt: "desc" }, { id: "desc" }]);
		expect(buildAdminLocationRequestListOrder(AdminLocationRequestListQuerySchema.parse({ sort: "name" })).orderBy).toEqual([{ name: "asc" }, { id: "asc" }]);
		expect(buildAdminLocationRequestListOrder(AdminLocationRequestListQuerySchema.parse({ sort: "createdAt" })).orderBy).toEqual([{ createdAt: "asc" }, { id: "asc" }]);
	});
});

describe("PrismaMerchantAdminReadRepository", () => {
	const prisma = new RecordingPrisma();
	const repository = new PrismaMerchantAdminReadRepository(prisma.transactions(), files([descriptor(FILE)]));

	beforeEach(() => {
		prisma.reset();
	});

	it("lists merchants with their owner, continuing after a cursor", async () => {
		prisma.answer("tenant.count", 2).answer("tenant.findMany", [tenantRow({ memberships: [{ userId: OWNER }] })]);
		const first = await repository.listMerchants(ACTOR, AdminMerchantListQuerySchema.parse({ limit: 1 }));
		prisma.reset();
		prisma
			.answer("tenant.count", 1)
			.answer("tenant.findMany", [tenantRow({ memberships: [], merchantProfile: null, deletedAt: BigInt(NOW), lifecycleState: "PROVISIONING" })]);

		const next = await repository.listMerchants(ACTOR, AdminMerchantListQuerySchema.parse({ limit: 1, cursor: first.nextCursor }));

		expect(first.items).toMatchObject([{ id: TENANT, ownerUserId: OWNER, legalName: "Kopi Sdn Bhd", status: "ACTIVE" }]);
		expect(next.items).toMatchObject([
			{ ownerUserId: null, legalName: null, category: "", city: "KUALA_LUMPUR", kybStatus: "PENDING", contactEmail: "", deletedAt: NOW, status: "ONBOARDING" },
		]);
		expect(prisma.argsOf("tenant.findMany")).toMatchObject([{ where: { AND: [{}, { OR: [{}, {}] }] } }]);
	});

	it("reads a merchant's detail with its documents, stores, owner and member count", async () => {
		const member = (role: string, userId: string): object => ({ role, userId, user: { id: userId, email: `${userId}@example.com`, fullName: userId } });
		prisma
			.answer(
				"tenant.findFirst",
				tenantRow({ memberships: [member("CASHIER", "cashier"), member("OWNER", OWNER)], _count: { memberships: 2 } }),
				tenantRow({ memberships: [], _count: { memberships: 0 }, merchantProfile: { ...PROFILE, kybFields: "not-an-object" } }),
				tenantRow({ memberships: [], _count: { memberships: 0 }, merchantProfile: null }),
				null,
			)
			.answer("tenantKybFile.findMany", [{ fileId: FILE }])
			.answer("location.findMany", [STORE_ROW], []);

		await expect(repository.getMerchantDetail(ACTOR, TENANT)).resolves.toMatchObject({
			ownerUserId: OWNER,
			ownerEmail: `${OWNER}@example.com`,
			ownerFullName: OWNER,
			memberCount: 2,
			kybFields: { ssm: "123" },
			documents: [{ id: FILE }],
			locations: [{ id: "loc-1", code: "kopi" }],
		});
		await expect(repository.getMerchantDetail(ACTOR, TENANT)).resolves.toMatchObject({ ownerUserId: null, ownerEmail: null, ownerFullName: null, kybFields: null });
		await expect(repository.getMerchantDetail(ACTOR, TENANT)).resolves.toMatchObject({ kybFields: null, legalName: null });
		await expect(repository.getMerchantDetail(ACTOR, TENANT)).resolves.toBeNull();
	});

	it("lists location requests oldest first, continuing after a cursor", async () => {
		const request = {
			id: "loc-1",
			tenantId: TENANT,
			tenant: { id: TENANT, slug: "kopi", displayName: "Kopi" },
			name: "Branch",
			code: "branch",
			addressText: "2 Jalan",
			city: null,
			contactPhone: null,
			status: "PENDING_APPROVAL",
			rejectionReason: null,
			isPrimary: false,
			requestedByUserId: OWNER,
			createdAt: BigInt(NOW),
		};
		prisma.answer("location.count", 2).answer("location.findMany", [request]);
		const first = await repository.listLocationRequests(ACTOR, AdminLocationRequestListQuerySchema.parse({ limit: 1, filter: { status: { eq: "PENDING_APPROVAL" } } }));
		prisma.reset();
		prisma.answer("location.count", 1).answer("location.findMany", [{ ...request, id: "loc-2" }]);

		const next = await repository.listLocationRequests(ACTOR, AdminLocationRequestListQuerySchema.parse({ limit: 1, cursor: first.nextCursor }));

		expect(first.items).toMatchObject([{ id: "loc-1", tenantSlug: "kopi", createdAt: NOW }]);
		expect(next.items).toMatchObject([{ id: "loc-2" }]);
		expect(prisma.argsOf("location.findMany")).toMatchObject([{ where: { AND: [{}, { OR: [{}, {}] }] } }]);
	});
});
