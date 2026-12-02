import { describe, expect, it } from "vitest";

import { RecordingPrisma } from "../../../../../../e2e/support/recording-prisma";
import type { BindableFile, FileBindingRequest, FileReferencePort } from "../../../../files/public-api";
import {
	createPrismaLoadTestTenant,
	LOAD_TEST_REWARD_COUNT,
	loadTestCustomerEmail,
	loadTestCustomerPhone,
	loadTestStaffEmail,
	PrismaLoadTestTenant,
	type LoadTestTenantRoles,
} from "../prisma-load-test-tenant";

const NOW = 1_800_000_000_000;
const TENANT = { id: "019a0000-0000-7000-8000-000000000001", slug: "load-test" };
const LOCATION_ID = "019a0000-0000-7000-8000-000000000002";
const PICTURE_ID = "019a0000-0000-7000-8000-000000000003";
const OPERATOR_ID = "019a0000-0000-7000-8000-000000000004";
const MANAGER_ROLE_ID = "019a0000-0000-7000-8000-000000000005";
const ROLES: LoadTestTenantRoles = { provision: (): Promise<void> => Promise.resolve(), roleIdFor: (): Promise<string> => Promise.resolve(MANAGER_ROLE_ID) };

/** The files context's lock: the picture is a READY reward image of the tenant. */
class ReadyPicture implements FileReferencePort {
	public lockForBinding(request: FileBindingRequest): Promise<readonly BindableFile[]> {
		return Promise.resolve(
			request.fileIds.map((id: string): BindableFile => ({
				id,
				category: "REWARD_IMAGE",
				status: "READY",
				tenantId: TENANT.id,
				uploadedById: OPERATOR_ID,
				originalName: "load-test-reward.png",
				mimeType: "image/png",
			})),
		);
	}
}

function tenantOver(prisma: RecordingPrisma): PrismaLoadTestTenant {
	return new PrismaLoadTestTenant(prisma.client, new ReadyPicture(), ROLES, (): number => NOW);
}

describe("PrismaLoadTestTenant's other paths", () => {
	it("is built on one transaction with the files and role ports bound to it", () => {
		expect(createPrismaLoadTestTenant(new RecordingPrisma().client)).toBeInstanceOf(PrismaLoadTestTenant);
	});

	it("creates the tenant (and its merchant profile) on first use, and answers its id", async () => {
		const prisma = new RecordingPrisma().answer("tenant.upsert", TENANT);

		await expect(tenantOver(prisma).ensureTenant()).resolves.toBe(TENANT.id);
		expect(prisma.operations()).toStrictEqual(["tenant.upsert", "tenantMerchantProfile.upsert"]);
	});

	it("counts the load-test users", async () => {
		const prisma = new RecordingPrisma().answer("user.count", 7);

		await expect(tenantOver(prisma).loadTestUserCount()).resolves.toBe(7);
		expect(prisma.argsOf("user.count")).toStrictEqual([{ where: { isLoadTestUser: true, isDeleted: false } }]);
	});

	it("purges the load-test users' rows when the tenant was never created, keeping no reward", async () => {
		const prisma = new RecordingPrisma()
			.answer("tenant.findFirst", null)
			.answer("user.findMany", [{ id: "user-1" }])
			.answer("rewardClaim.findMany", [{ id: "claim-1" }])
			.answer("rewardRedemption.deleteMany", { count: 2 });

		const purged = await tenantOver(prisma).purge();

		expect(purged.deletedRows).toBe(2);
		expect(prisma.operations()).not.toContain("reward.findMany");
		expect(prisma.operations()).not.toContain("reward.updateMany");
		expect(prisma.argsOf("rewardRedemption.deleteMany")).toStrictEqual([{ where: { OR: [{ claimId: { in: ["claim-1"] } }] } }]);
		expect(prisma.argsOf("rewardSale.deleteMany")).toStrictEqual([{ where: { userId: { in: ["user-1"] } } }]);
	});

	it("creates the store when missing, keeps an existing staff membership, and skips a marked reward whose slot is unreadable", async () => {
		const staffEmail = loadTestStaffEmail(0);
		const prisma = new RecordingPrisma()
			.answer("tenant.upsert", TENANT)
			.answer("location.findFirst", null)
			.answer("location.create", { id: LOCATION_ID })
			.answer("user.findMany", [{ id: "customer-1" }], [{ id: "staff-1", email: staffEmail }])
			.answer("rewardLegalAcceptance.findMany", [{ userId: "customer-1" }])
			.answer("membership.findFirst", { id: "membership-1" })
			.answer("reward.findMany", [{ id: "unreadable", metadata: null }])
			.answer("reward.create", { id: "reward-new" });

		const provisioned = await tenantOver(prisma).provision({ customers: 1, staff: 1, passwordHash: "hash", rewardImageFileId: PICTURE_ID });

		expect(provisioned).toStrictEqual({
			tenantId: TENANT.id,
			tenantSlug: TENANT.slug,
			customerEmails: [loadTestCustomerEmail(0)],
			customerPhones: [loadTestCustomerPhone(0)],
			staffEmails: [staffEmail],
		});
		expect(prisma.callsTo("rewardLegalAcceptance.createMany")).toStrictEqual([[{ data: [] }]]);
		expect(prisma.callsTo("location.create")).toHaveLength(1);
		expect(prisma.operations()).not.toContain("membership.create");
		expect(prisma.callsTo("reward.create")).toHaveLength(LOAD_TEST_REWARD_COUNT);
	});
});
