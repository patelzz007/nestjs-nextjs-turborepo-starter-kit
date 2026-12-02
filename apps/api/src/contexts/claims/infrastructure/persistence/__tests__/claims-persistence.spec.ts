import { epochMs, RewardClaimListQuerySchema } from "@workspace/shared";
import { beforeEach, describe, expect, it } from "vitest";

import { RecordingPrisma } from "../../../../../../e2e/support/recording-prisma";
import type { ActorContext } from "../../../../../platform/application/actor-context";
import { TransactionalEventCollector } from "../../../../../platform/application/events/transactional-event-collector";
import { RewardCodeHasher } from "../../../../../platform/infrastructure/crypto/reward-code-hasher";
import { USER_OWNED_DATA_SCOPE } from "../../../../../platform/infrastructure/unit-of-work/actor-to-rls-context";
import { PrismaReadExecutor } from "../../../../../platform/infrastructure/unit-of-work/prisma-read-executor";
import { ClaimHold } from "../../../domain/aggregates/claim-hold.aggregate";
import { OtpChallenge } from "../../../domain/aggregates/otp-challenge.aggregate";
import { RewardClaim } from "../../../domain/aggregates/reward-claim.aggregate";
import { ClaimNotActiveError, ClaimNotFoundError, OtpAttemptsExhaustedError } from "../../../domain/errors/claims.errors";
import { createClaimsTransactionalPorts } from "../claims-transactional-ports";
import { PrismaClaimHoldRepository } from "../prisma-claim-hold.repository";
import { PrismaClaimView } from "../prisma-claim.view";
import { PrismaClaimReadRepository } from "../prisma-claims.read-repository";
import { PrismaLegacyRewardNoticeStore } from "../prisma-legacy-reward-notice.store";
import { PrismaOtpChallengeRepository } from "../prisma-otp-challenge.repository";
import { PrismaRewardClaimRepository } from "../prisma-reward-claim.repository";

const USER = "11111111-1111-4111-8111-111111111111";
const REWARD = "22222222-2222-4222-8222-222222222222";
const TENANT = "33333333-3333-4333-8333-333333333333";
const CLAIM = "44444444-4444-4444-8444-444444444444";
const HOLD = "55555555-5555-4555-8555-555555555555";
const OTP = "66666666-6666-4666-8666-666666666666";
const PHONE = "+60123456789";
const NOW = epochMs(1_800_000_000_000);
const LATER = epochMs(1_800_000_600_000);
const EARLIER = epochMs(1_799_999_000_000);
const CODES = { redemptionTokenHash: "qr-hash", backupCodeHash: "backup-hash" };
const PERSON: ActorContext = {
	kind: "user",
	userId: USER,
	sessionId: "session-1",
	tenantId: null,
	isSuperAdmin: false,
	accessScope: "tenant",
	impersonatorUserId: null,
	request: { requestId: "req-1", ip: null, userAgent: null, deviceLabel: null, endpoint: null },
};

/** A stored claim row: PENDING, unexpired at NOW. */
function claimRow(overrides: object = {}): object {
	return {
		id: CLAIM,
		createdAt: BigInt(NOW),
		createdBy: null,
		updatedAt: BigInt(NOW),
		updatedBy: null,
		isDeleted: false,
		deletedAt: null,
		deletedBy: null,
		userId: USER,
		rewardId: REWARD,
		referralId: null,
		redemptionTokenHash: CODES.redemptionTokenHash,
		backupCodeHash: CODES.backupCodeHash,
		status: "PENDING",
		isReferrerCredit: false,
		claimedAt: BigInt(NOW),
		claimExpiresAt: BigInt(LATER),
		redeemedAt: null,
		...overrides,
	};
}

/** A claim as a command loads it. */
function loadedClaim(claimExpiresAt = LATER): RewardClaim {
	return RewardClaim.rehydrate({
		id: CLAIM,
		userId: USER,
		rewardId: REWARD,
		referralId: null,
		status: "PENDING",
		isReferrerCredit: false,
		claimedAt: NOW,
		claimExpiresAt,
		redeemedAt: null,
		codes: CODES,
	});
}

let prisma: RecordingPrisma;

beforeEach(() => {
	prisma = new RecordingPrisma();
});

describe("PrismaRewardClaimRepository", () => {
	it("stores a new claim with its code hashes", async () => {
		await new PrismaRewardClaimRepository(prisma.client).add(
			RewardClaim.create({ id: CLAIM, userId: USER, rewardId: REWARD, referralId: null, codes: CODES, rewardExpiry: LATER }, NOW),
		);

		expect(prisma.argsOf("rewardClaim.create")).toMatchObject([{ data: { id: CLAIM, redemptionTokenHash: "qr-hash", backupCodeHash: "backup-hash", status: "PENDING" } }]);
	});

	it("loads the user's own claim, by id, and a referral's credit claim, or none", async () => {
		const repository = new PrismaRewardClaimRepository(prisma.client);
		prisma.answer("rewardClaim.findFirst", claimRow({ redeemedAt: BigInt(NOW), status: "REDEEMED" }), null, claimRow(), null, claimRow({ isReferrerCredit: true }), null);

		await expect(repository.getForUser(CLAIM, USER)).resolves.toMatchObject({ id: CLAIM, currentStatus: "REDEEMED" });
		await expect(repository.getForUser(CLAIM, USER)).rejects.toBeInstanceOf(ClaimNotFoundError);
		await expect(repository.findById(CLAIM)).resolves.toMatchObject({ id: CLAIM });
		await expect(repository.findById(CLAIM)).resolves.toBeNull();
		await expect(repository.findReferrerCredit("referral-1")).resolves.toMatchObject({ id: CLAIM });
		await expect(repository.findReferrerCredit("referral-1")).resolves.toBeNull();
	});

	it("counts the claims that hold a unit, and lists the overdue ones with their tenant", async () => {
		const repository = new PrismaRewardClaimRepository(prisma.client);
		prisma.answer("rewardClaim.count", 2).answer("rewardClaim.findMany", [{ id: CLAIM, reward: { tenantId: TENANT } }]);

		await expect(repository.countHeld(USER, REWARD)).resolves.toBe(2);
		await expect(repository.listOverdue(true, NOW, 10)).resolves.toStrictEqual([{ claimId: CLAIM, tenantId: TENANT }]);
		expect(prisma.argsOf("rewardClaim.count")).toStrictEqual([{ where: { userId: USER, rewardId: REWARD, isDeleted: false, status: { in: ["PENDING", "REDEEMED"] } } }]);
	});

	it("saves on the loaded status, requiring a live claim when codes rotated, and refuses a claim that moved", async () => {
		const repository = new PrismaRewardClaimRepository(prisma.client);
		prisma.answer("rewardClaim.updateMany", { count: 1 }, { count: 0 });
		const rotated = loadedClaim();
		rotated.issueCodes({ redemptionTokenHash: "new-qr", backupCodeHash: "new-backup" }, NOW);

		await repository.save(rotated);
		const expired = loadedClaim(EARLIER);
		expired.expire(TENANT, NOW);
		await expect(repository.save(expired)).rejects.toBeInstanceOf(ClaimNotActiveError);
		expect(prisma.argsOf("rewardClaim.updateMany")).toMatchObject([
			{ where: { id: CLAIM, isDeleted: false, status: "PENDING", claimExpiresAt: { gte: NOW } }, data: { redemptionTokenHash: "new-qr" } },
			{ where: { id: CLAIM, isDeleted: false, status: "PENDING" }, data: { status: "EXPIRED" } },
		]);
		const [, expiredWrite] = prisma.argsOf("rewardClaim.updateMany");
		expect(expiredWrite).not.toHaveProperty("where.claimExpiresAt");
	});

	it("refuses to save a claim that was never stored", async () => {
		const created = RewardClaim.create({ id: CLAIM, userId: USER, rewardId: REWARD, referralId: null, codes: CODES, rewardExpiry: LATER }, NOW);

		await expect(new PrismaRewardClaimRepository(prisma.client).saveIfUnchanged(created)).rejects.toBeInstanceOf(ClaimNotFoundError);
	});

	it("looks a claim up by either code's hashes, and maps claims to their rewards", async () => {
		const repository = new PrismaRewardClaimRepository(prisma.client);
		prisma.answer("rewardClaim.findFirst", { id: CLAIM }, null, { id: CLAIM }, null).answer("rewardClaim.findMany", [{ id: CLAIM, rewardId: REWARD }]);

		await expect(repository.findByRedemptionTokenHash(["a", "b"])).resolves.toBe(CLAIM);
		await expect(repository.findByRedemptionTokenHash(["a"])).resolves.toBeNull();
		await expect(repository.findByBackupCodeHash(["a"])).resolves.toBe(CLAIM);
		await expect(repository.findByBackupCodeHash(["a"])).resolves.toBeNull();
		await expect(repository.rewardIdsOf([CLAIM, CLAIM])).resolves.toStrictEqual(new Map([[CLAIM, REWARD]]));
		expect(prisma.argsOf("rewardClaim.findMany")).toStrictEqual([{ where: { id: { in: [CLAIM] } }, select: { id: true, rewardId: true } }]);
	});
});

describe("PrismaClaimHoldRepository", () => {
	const holdRow = { id: HOLD, userId: USER, rewardId: REWARD, status: "ACTIVE", expiresAt: BigInt(LATER), settledAt: null };

	it("places, loads and finds a live hold, or none", async () => {
		const repository = new PrismaClaimHoldRepository(prisma.client);
		prisma.answer("rewardClaimHold.findFirst", { ...holdRow, status: "CONVERTED", settledAt: BigInt(NOW) }, null, holdRow, null);

		await repository.add(ClaimHold.place(HOLD, USER, REWARD, NOW));
		await expect(repository.findById(HOLD)).resolves.toMatchObject({ id: HOLD });
		await expect(repository.findById(HOLD)).resolves.toBeNull();
		await expect(repository.findLive(USER, REWARD, NOW)).resolves.toMatchObject({ id: HOLD, expiresAt: LATER });
		await expect(repository.findLive(USER, REWARD, NOW)).resolves.toBeNull();
		expect(prisma.argsOf("rewardClaimHold.create")).toMatchObject([{ data: { id: HOLD, status: "ACTIVE", settledAt: null } }]);
	});

	it("counts live and recent holds, lists the overdue ones and saves on ACTIVE", async () => {
		const repository = new PrismaClaimHoldRepository(prisma.client);
		prisma
			.answer("rewardClaimHold.count", 1, 3)
			.answer("rewardClaimHold.findMany", [{ id: HOLD, reward: { tenantId: TENANT } }])
			.answer("rewardClaimHold.updateMany", { count: 1 }, { count: 0 });
		const hold = ClaimHold.rehydrate({ id: HOLD, userId: USER, rewardId: REWARD, status: "ACTIVE", expiresAt: LATER, settledAt: null });

		await expect(repository.countLive(USER, NOW)).resolves.toBe(1);
		await expect(repository.countTakenSince(USER, REWARD, EARLIER)).resolves.toBe(3);
		await expect(repository.listOverdue(NOW, 5)).resolves.toStrictEqual([{ holdId: HOLD, tenantId: TENANT }]);
		await expect(repository.saveIfUnchanged(hold)).resolves.toBe(true);
		await expect(repository.saveIfUnchanged(hold)).resolves.toBe(false);
	});
});

describe("PrismaOtpChallengeRepository", () => {
	const otpRow = { id: OTP, userId: USER, phone: PHONE, rewardId: REWARD, codeHash: "h", expiresAt: BigInt(LATER), attempts: 1, failedAttempts: 1, consumedAt: null };

	it("stores a challenge and finds the newest active one for its reward, or none", async () => {
		const repository = new PrismaOtpChallengeRepository(prisma.client);
		prisma.answer("rewardOtpChallenge.findFirst", otpRow, { ...otpRow, consumedAt: BigInt(NOW) }, { ...otpRow, rewardId: null }, null);

		await repository.add(OtpChallenge.issue(OTP, USER, PHONE, REWARD, "h", NOW));
		await expect(repository.findActive(USER, PHONE, REWARD, NOW)).resolves.toMatchObject({ id: OTP, isConsumed: false });
		await expect(repository.findActive(USER, PHONE, REWARD, NOW)).resolves.toMatchObject({ isConsumed: true });
		await expect(repository.findActive(USER, PHONE, REWARD, NOW)).resolves.toBeNull();
		await expect(repository.findActive(USER, PHONE, REWARD, NOW)).resolves.toBeNull();
		expect(prisma.argsOf("rewardOtpChallenge.create")).toMatchObject([{ data: { id: OTP, purpose: "CLAIM", attempts: 0 } }]);
	});

	it("records an attempt at the count it was loaded with, and refuses one a concurrent attempt beat", async () => {
		const repository = new PrismaOtpChallengeRepository(prisma.client);
		prisma.answer("rewardOtpChallenge.updateMany", { count: 1 }, { count: 0 });
		const challenge = OtpChallenge.rehydrate({
			id: OTP,
			userId: USER,
			phone: PHONE,
			rewardId: REWARD,
			codeHash: "h",
			expiresAt: LATER,
			attempts: 1,
			failedAttempts: 1,
			consumedAt: null,
		});
		challenge.verify("wrong", NOW);

		await repository.recordAttempt(challenge);
		await expect(repository.recordAttempt(challenge)).rejects.toBeInstanceOf(OtpAttemptsExhaustedError);
		const [first] = prisma.argsOf("rewardOtpChallenge.updateMany");
		expect(first).toMatchObject({ where: { id: OTP, consumedAt: null, attempts: { equals: 1, lt: 5 } }, data: { attempts: 2, failedAttempts: 2 } });
	});
});

describe("claims' views and reads", () => {
	it("reads a claim back in the command's transaction, or refuses a missing one", async () => {
		prisma.answer("rewardClaim.findFirst", { ...claimRow({ deletedAt: BigInt(NOW) }), reward: { title: "Free coffee" } }, null);
		const view = new PrismaClaimView(prisma.client);

		await expect(view.getResponse(CLAIM)).resolves.toMatchObject({ id: CLAIM, rewardTitle: "Free coffee", deletedAt: NOW, redeemedAt: null });
		await expect(view.getResponse(CLAIM)).rejects.toBeInstanceOf(ClaimNotFoundError);
	});

	it("pages the user's claims by status, keyset after the first page, and finds one, or none", async () => {
		const reads = new PrismaClaimReadRepository(new PrismaReadExecutor(prisma.transactions(), USER_OWNED_DATA_SCOPE));
		const row = { ...claimRow(), reward: { title: "Free coffee" } };
		prisma.answer("rewardClaim.count", 2).answer("rewardClaim.findMany", [row]).answer("rewardClaim.findFirst", row, null);
		const filter = { status: { eq: "PENDING" } };

		const first = await reads.listForUser(PERSON, USER, RewardClaimListQuerySchema.parse({ limit: "1", filter }));
		await reads.listForUser(PERSON, USER, RewardClaimListQuerySchema.parse({ limit: "1", cursor: first.nextCursor, filter }));
		await reads.listForUser(PERSON, USER, RewardClaimListQuerySchema.parse({ sort: "createdAt" }));
		await expect(reads.findForUser(PERSON, USER, CLAIM)).resolves.toMatchObject({ id: CLAIM, rewardTitle: "Free coffee" });
		await expect(reads.findForUser(PERSON, USER, CLAIM)).resolves.toBeNull();

		expect(first).toMatchObject({ items: [{ id: CLAIM, rewardTitle: "Free coffee" }], hasNext: true });
		const [firstPage, keysetPage, sorted] = prisma.argsOf("rewardClaim.findMany");
		expect(firstPage).toMatchObject({ where: { AND: [{ userId: USER, isDeleted: false }, { status: { equals: "PENDING" } }] } });
		expect(keysetPage).toMatchObject({ where: { AND: [{}, { OR: [{ claimedAt: { lt: NOW } }, { claimedAt: NOW, id: { lt: CLAIM } }] }] } });
		expect(sorted).toMatchObject({ orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
	});
});

describe("PrismaLegacyRewardNoticeStore", () => {
	it("takes a batch, reading the flat metadata pairs and dropping anything else", async () => {
		const notice = { id: "n-1", userId: USER, type: "REWARD_APPROVED", title: "T", body: "B", createdAt: BigInt(NOW) };
		prisma.answer("rewardNotification.findMany", [
			{ ...notice, metadata: { rewardId: REWARD }, readAt: BigInt(NOW) },
			{ ...notice, metadata: null, readAt: null },
			{ ...notice, metadata: { nested: { not: "flat" } }, readAt: null },
		]);

		const batch = await new PrismaLegacyRewardNoticeStore(prisma.client).takeBatch(10);

		expect(batch.map((item) => [item.metadata, item.readAt])).toStrictEqual([
			[{ rewardId: REWARD }, NOW],
			[{}, null],
			[{}, null],
		]);
	});

	it("retires the moved rows, and nothing for none", async () => {
		const store = new PrismaLegacyRewardNoticeStore(prisma.client);

		await store.retire([], NOW, "system");
		await store.retire(["n-1"], NOW, "system");

		expect(prisma.argsOf("rewardNotification.updateMany")).toStrictEqual([
			{
				where: { id: { in: ["n-1"] }, isDeleted: false },
				data: { isDeleted: true, deletedAt: BigInt(NOW), deletedBy: "system", updatedAt: BigInt(NOW), updatedBy: "system" },
			},
		]);
	});
});

describe("claims' ports bound to another context's transaction", () => {
	it("hands pos a claim redemption on its own transaction", () => {
		const hasher = new RewardCodeHasher({ 1: Buffer.alloc(32, 7).toString("base64") });

		expect(createClaimsTransactionalPorts(prisma.client, hasher, new TransactionalEventCollector()).redemption).toBeDefined();
	});
});
