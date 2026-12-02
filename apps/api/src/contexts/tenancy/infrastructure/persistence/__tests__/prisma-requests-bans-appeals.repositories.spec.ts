import { Prisma } from "@prisma/client";
import { epochMs, TenantCustomerBanListQuerySchema } from "@workspace/shared";
import { beforeEach, describe, expect, it } from "vitest";

import { RecordingPrisma } from "../../../../../../e2e/support/recording-prisma";
import { AccessRequest } from "../../../domain/aggregates/access-request.aggregate";
import { CustomerBan } from "../../../domain/aggregates/customer-ban.aggregate";
import { SuspensionAppeal } from "../../../domain/aggregates/suspension-appeal.aggregate";
import {
	AccessRequestAlreadyReviewedError,
	AccessRequestPendingError,
	TenantAppealNotPendingError,
	TenantAppealPendingError,
	TenantCustomerAlreadyBannedError,
	TenantCustomerBanNotFoundError,
} from "../../../domain/errors/tenants.errors";
import { PrismaAccessRequestRepository } from "../prisma-access-request.repository";
import { PrismaCustomerBanReadRepository } from "../prisma-customer-ban.read-repository";
import { PrismaCustomerBanRepository } from "../prisma-customer-ban.repository";
import { PrismaSuspensionAppealRepository } from "../prisma-suspension-appeal.repository";

const NOW = epochMs(1_800_000_000_000);
const TENANT = "33333333-3333-4333-8333-333333333333";
const USER = "11111111-1111-4111-8111-111111111111";
const ADMIN = "22222222-2222-4222-8222-222222222222";

function duplicate(): Prisma.PrismaClientKnownRequestError {
	return new Prisma.PrismaClientKnownRequestError("duplicate", { code: "P2002", clientVersion: "test" });
}

describe("PrismaAccessRequestRepository", () => {
	const prisma = new RecordingPrisma();
	const repository = new PrismaAccessRequestRepository(prisma.client);
	const row = { id: "ar-1", tenantId: TENANT, userId: USER, status: "PENDING", message: "Let me in", createdAt: BigInt(NOW) };

	beforeEach(() => {
		prisma.reset();
	});

	it("knows a pending request and finds one in the tenant", async () => {
		prisma.answer("tenantAccessRequest.findFirst", { id: "ar-1" }, null, row, null);

		await expect(repository.hasPending(TENANT, USER)).resolves.toBe(true);
		await expect(repository.hasPending(TENANT, USER)).resolves.toBe(false);
		await expect(repository.findInTenant(TENANT, "ar-1")).resolves.toMatchObject({ id: "ar-1", currentStatus: "PENDING" });
		await expect(repository.findInTenant(TENANT, "ar-1")).resolves.toBeNull();
		expect(repository.nextId()).toHaveLength(36);
	});

	it("opens a request, and reports a concurrent duplicate as pending", async () => {
		prisma.answer("tenantAccessRequest.create", row);
		const request = AccessRequest.open("ar-1", TENANT, USER, "Let me in", { isMember: false, hasPendingRequest: false });

		await expect(repository.add(request)).resolves.toEqual({ ...row, createdAt: NOW });
		prisma.rejectWith("tenantAccessRequest.create", duplicate());
		await expect(repository.add(request)).rejects.toBeInstanceOf(AccessRequestPendingError);
	});

	it("saves a review once, and nothing for an unreviewed request", async () => {
		prisma.answer("tenantAccessRequest.updateMany", { count: 1 }, { count: 0 });
		const approved = AccessRequest.rehydrate({ ...row, createdAt: NOW });
		approved.approve(ADMIN, NOW);

		await repository.save(AccessRequest.rehydrate({ ...row, createdAt: NOW }));
		await repository.save(approved);
		await expect(repository.save(approved)).rejects.toBeInstanceOf(AccessRequestAlreadyReviewedError);

		expect(prisma.argsOf("tenantAccessRequest.updateMany")).toContainEqual({
			where: { id: "ar-1", tenantId: TENANT, status: "PENDING" },
			data: { status: "APPROVED", reviewedById: ADMIN, reviewedAt: BigInt(NOW), updatedAt: BigInt(NOW) },
		});
	});
});

describe("PrismaCustomerBanRepository", () => {
	const prisma = new RecordingPrisma();
	const repository = new PrismaCustomerBanRepository(prisma.client);
	const state = { id: "ban-1", tenantId: TENANT, customerUserId: USER, sourceRedemptionId: null, reason: "abuse", bannedByUserId: ADMIN, bannedAt: NOW };

	beforeEach(() => {
		prisma.reset();
	});

	it("adds a ban, refusing a second active one", async () => {
		await repository.add(CustomerBan.issue("ban-1", { ...state }));
		prisma.rejectWith("tenantCustomerBan.create", duplicate());

		await expect(repository.add(CustomerBan.issue("ban-1", { ...state }))).rejects.toBeInstanceOf(TenantCustomerAlreadyBannedError);
		expect(prisma.argsOf("tenantCustomerBan.create")).toMatchObject([{ data: { id: "ban-1", bannedAt: NOW, createdAt: NOW, updatedAt: NOW }, select: { id: true } }, {}]);
		expect(repository.nextId()).toHaveLength(36);
	});

	it("locks and loads an active ban", async () => {
		prisma.answer("tenantCustomerBan.findFirst", { ...state, bannedAt: BigInt(NOW) }, null);

		await expect(repository.findActiveForUpdate(TENANT, "ban-1")).resolves.toMatchObject({ id: "ban-1", snapshot: { bannedAt: NOW } });
		await expect(repository.findActiveForUpdate(TENANT, "ban-1")).resolves.toBeNull();
		expect(prisma.sqlOf("$queryRaw").every((sql) => sql.endsWith("FOR UPDATE"))).toBe(true);
	});

	it("lifts a ban once, and writes nothing for an unlifted one", async () => {
		prisma.answer("tenantCustomerBan.updateMany", { count: 1 }, { count: 0 });
		const ban = CustomerBan.rehydrate(state);
		ban.liftBy(ADMIN, NOW);

		await repository.save(CustomerBan.rehydrate(state));
		await repository.save(ban);
		await expect(repository.save(ban)).rejects.toBeInstanceOf(TenantCustomerBanNotFoundError);

		expect(prisma.argsOf("tenantCustomerBan.updateMany")).toContainEqual({
			where: { id: "ban-1", tenantId: TENANT, liftedAt: null, isDeleted: false },
			data: { liftedAt: NOW, liftedByUserId: ADMIN, updatedAt: NOW, updatedBy: ADMIN },
		});
	});
});

describe("PrismaCustomerBanReadRepository", () => {
	const prisma = new RecordingPrisma();
	const repository = new PrismaCustomerBanReadRepository(prisma.transactions());
	const row = {
		id: "ban-1",
		reason: "abuse",
		bannedAt: BigInt(NOW),
		createdAt: BigInt(NOW),
		bannedBy: { id: ADMIN, fullName: "Admin" },
		sourceRedemption: { id: "red-1", redeemedAt: BigInt(NOW), claim: { reward: { title: "Free coffee" } } },
	};

	beforeEach(() => {
		prisma.reset();
	});

	it("lists active bans with the redemption they came from, continuing after a cursor", async () => {
		prisma.answer("tenantCustomerBan.count", 2).answer("tenantCustomerBan.findMany", [row]);
		const first = await repository.listActive(TENANT, TenantCustomerBanListQuerySchema.parse({ limit: 1 }));
		prisma.reset();
		prisma.answer("tenantCustomerBan.count", 1).answer("tenantCustomerBan.findMany", [{ ...row, id: "ban-2", sourceRedemption: null }]);

		const next = await repository.listActive(TENANT, TenantCustomerBanListQuerySchema.parse({ limit: 1, cursor: first.nextCursor }));

		expect(first.items).toEqual([
			{
				id: "ban-1",
				reason: "abuse",
				bannedAt: NOW,
				bannedBy: { id: ADMIN, fullName: "Admin" },
				source: { redemptionId: "red-1", rewardTitle: "Free coffee", redeemedAt: NOW },
			},
		]);
		expect(next.items).toMatchObject([{ id: "ban-2", source: null }]);
		expect(prisma.argsOf("tenantCustomerBan.findMany")).toMatchObject([{ where: { AND: [{ tenantId: TENANT, liftedAt: null, isDeleted: false }, { OR: [{}, {}] }] } }]);
	});

	it("reads one ban", async () => {
		prisma.answer("tenantCustomerBan.findFirst", row, null);

		await expect(repository.findById(TENANT, "ban-1")).resolves.toMatchObject({ id: "ban-1" });
		await expect(repository.findById(TENANT, "ban-1")).resolves.toBeNull();
	});
});

describe("PrismaSuspensionAppealRepository", () => {
	const prisma = new RecordingPrisma();
	const repository = new PrismaSuspensionAppealRepository(prisma.client);
	const state = { id: "ap-1", tenantId: TENANT, submittedByUserId: USER, message: "Please", status: "PENDING", reviewedByUserId: null, reviewedAt: null, reviewNote: null };

	beforeEach(() => {
		prisma.reset();
	});

	it("submits an appeal, refusing a second pending one", async () => {
		await repository.add(SuspensionAppeal.submit("ap-1", TENANT, USER, "Please"));
		prisma.rejectWith("tenantSuspensionAppeal.create", duplicate());

		await expect(repository.add(SuspensionAppeal.submit("ap-1", TENANT, USER, "Please"))).rejects.toBeInstanceOf(TenantAppealPendingError);
		expect(repository.nextId()).toHaveLength(36);
	});

	it("locks and loads the pending appeal and one by id", async () => {
		prisma.answer("tenantSuspensionAppeal.findFirst", state, { ...state, status: "ACCEPTED", reviewedAt: BigInt(NOW) }, null);

		await expect(repository.findPendingForUpdate(TENANT)).resolves.toMatchObject({ status: "PENDING" });
		await expect(repository.findForUpdate(TENANT, "ap-1")).resolves.toMatchObject({ status: "ACCEPTED" });
		await expect(repository.findForUpdate(TENANT, "ap-1")).resolves.toBeNull();
		expect(prisma.argsOf("tenantSuspensionAppeal.findFirst")).toMatchObject([
			{ where: { tenantId: TENANT, status: "PENDING", isDeleted: false } },
			{ where: { id: "ap-1", tenantId: TENANT, isDeleted: false } },
			{ where: { id: "ap-1" } },
		]);
	});

	it("saves a review once, and nothing for an unreviewed appeal", async () => {
		prisma.answer("tenantSuspensionAppeal.updateMany", { count: 1 }, { count: 0 });
		const appeal = SuspensionAppeal.rehydrate(state);
		appeal.accept(ADMIN, "ok", NOW);

		await repository.save(SuspensionAppeal.rehydrate(state));
		await repository.save(appeal);
		await expect(repository.save(appeal)).rejects.toBeInstanceOf(TenantAppealNotPendingError);

		expect(prisma.argsOf("tenantSuspensionAppeal.updateMany")).toContainEqual({
			where: { id: "ap-1", tenantId: TENANT, status: "PENDING", isDeleted: false },
			data: { status: "ACCEPTED", reviewedByUserId: ADMIN, reviewedAt: NOW, reviewNote: "ok", updatedAt: NOW },
		});
	});
});
