import type { RewardStatus } from "@prisma/client";
import { epochMs } from "@workspace/shared";
import { beforeEach, describe, expect, it } from "vitest";

import { RecordingPrisma } from "../../../../../../e2e/support/recording-prisma";
import { ConcurrentModificationError } from "../../../../../platform/infrastructure/persistence/persistence.errors";
import { Reward } from "../../../domain/aggregates/reward.aggregate";
import {
	CUSTOMER_ID,
	LOADED_UPDATED_AT,
	NOW,
	REFERRER_ID,
	REVIEWER_ID,
	REWARD_ID,
	STORE_A,
	TENANT_ID,
	TIERS_OFF,
	newReward,
	referrerRow,
	rewardState,
} from "../../../domain/__tests__/reward-state.fixture";
import { RewardNotFoundError } from "../../../domain/errors/reward.errors";
import { RewardAudience } from "../../../domain/value-objects/reward-audience.value-object";
import { RewardLocationScope } from "../../../domain/value-objects/reward-location-scope.value-object";
import { RewardRulesValue } from "../../../domain/value-objects/reward-rules.value-object";
import { PrismaRewardRepository } from "../prisma-reward.repository";
import { buildRewardRow } from "./reward-row.fixture";

const NEW_IMAGE = "99999999-9999-4999-8999-999999999999";
const MERCHANT = { actorId: CUSTOMER_ID, locationIds: null };
const STORE_ROW = { locationId: STORE_A, location: { isDeleted: false, status: "ACTIVE" } };

/** A stored consumer reward as a command load reads it (images, stores, audience, referrer child). */
function aggregateRow(overrides: object = {}): object {
	return {
		...buildRewardRow({ id: REWARD_ID, tenantId: TENANT_ID, status: "PUBLISHED", updatedAt: BigInt(LOADED_UPDATED_AT) }),
		images: [{ fileId: "66666666-6666-4666-8666-666666666666" }],
		locationScopes: [],
		audienceMembers: [],
		referrerReward: null,
		...overrides,
	};
}

/** The referrer child row, live unless overridden. */
function childRow(status: RewardStatus, overrides: object = {}): object {
	return { ...buildRewardRow({ id: REFERRER_ID, tenantId: TENANT_ID, rewardKind: "REFERRER", status, updatedAt: BigInt(LOADED_UPDATED_AT) }), ...overrides };
}

let prisma: RecordingPrisma;
let repository: PrismaRewardRepository;

beforeEach(() => {
	prisma = new RecordingPrisma();
	repository = new PrismaRewardRepository(prisma.client);
});

describe("PrismaRewardRepository loads", () => {
	it("rebuilds a reward with its stored rules, stores, chosen customers and no deleted referrer child", async () => {
		prisma.answer(
			"reward.findFirst",
			aggregateRow({
				rewardType: "DISCOUNT",
				rewardValue: 10,
				freeItemName: null,
				freeItemSku: null,
				rules: { maxUsePerUser: 2 },
				minSpendMinor: 500,
				startDate: BigInt(NOW),
				locationScopeType: "SELECTED",
				locationScopes: [STORE_ROW, { locationId: CUSTOMER_ID, location: { isDeleted: true, status: "ACTIVE" } }],
				audienceType: "SELECTED_CUSTOMERS",
				audienceMembers: [{ userId: CUSTOMER_ID }],
				referrerReward: childRow("PUBLISHED", { isDeleted: true }),
			}),
		);

		const reward = await repository.getConsumerInTenant(TENANT_ID, REWARD_ID);

		const snapshot = reward.snapshot();
		expect(snapshot).toMatchObject({ startDate: NOW, referrer: null, offer: { freeItem: null }, audience: { customerIds: [CUSTOMER_ID] } });
		expect(snapshot.rules.maxUsePerUser()).toBe(2);
		expect(prisma.argsOf("reward.findFirst")).toMatchObject([{ where: { id: REWARD_ID, tenantId: TENANT_ID, isDeleted: false, rewardKind: "CONSUMER" } }]);
	});

	it("loads a consumer reward with its live referrer child, or refuses or answers none for a missing one", async () => {
		prisma.answer("reward.findFirst", aggregateRow({ referrerReward: childRow("PUBLISHED") }), null, null, null);

		await expect(repository.getConsumer(REWARD_ID)).resolves.toMatchObject({ referrerChild: { id: REFERRER_ID } });
		await expect(repository.getConsumer(REWARD_ID)).rejects.toBeInstanceOf(RewardNotFoundError);
		await expect(repository.findConsumer(REWARD_ID)).resolves.toBeNull();
		await expect(repository.getConsumerInTenant(TENANT_ID, REWARD_ID)).rejects.toBeInstanceOf(RewardNotFoundError);
	});

	it("locks the reward (and its referrer child for a credit) before loading it, and refuses a missing one", async () => {
		prisma.answer("reward.findFirst", aggregateRow(), aggregateRow(), null);

		await expect(repository.getForInventory(REWARD_ID)).resolves.toMatchObject({ id: REWARD_ID });
		await expect(repository.getForReferralCredit(REWARD_ID)).resolves.toMatchObject({ id: REWARD_ID });
		await expect(repository.getLive(REWARD_ID)).rejects.toBeInstanceOf(RewardNotFoundError);
		expect(prisma.sqlOf("$queryRaw").map((sql: string): boolean => sql.includes("FOR UPDATE"))).toStrictEqual([true, true, true]);
	});
});

describe("PrismaRewardRepository.add", () => {
	it("stores a plain reward with its images and nothing else", async () => {
		await repository.add(Reward.create(newReward({ rules: RewardRulesValue.fromStorage(null, 500) }), NOW));

		expect(prisma.operations().filter((operation: string): boolean => operation.includes("."))).toStrictEqual(["reward.create", "rewardImage.createMany"]);
		expect(prisma.argsOf("reward.create")).toMatchObject([{ data: { id: REWARD_ID, minSpendMinor: 500, freeItemName: "Latte" } }]);
	});

	it("stores a discount with no free item and its other rules as JSON", async () => {
		await repository.add(
			Reward.create(
				newReward({
					offer: { rewardType: "DISCOUNT", rewardValue: 10, freeItem: null, termsConditions: null, category: "cafe" },
					rules: RewardRulesValue.fromStorage({ maxUsePerUser: 2 }, null),
				}),
				NOW,
			),
		);

		expect(prisma.argsOf("reward.create")).toMatchObject([{ data: { freeItemName: null, freeItemSku: null, rules: { maxUsePerUser: 2 }, minSpendMinor: null } }]);
	});

	it("stores the chosen stores and customers of a narrowed reward", async () => {
		await repository.add(Reward.create(newReward({ locationScope: RewardLocationScope.selected([STORE_A]), audience: RewardAudience.selected([CUSTOMER_ID]) }), NOW));

		expect(prisma.argsOf("rewardLocationScope.createMany")).toStrictEqual([{ data: [{ tenantId: TENANT_ID, rewardId: REWARD_ID, locationId: STORE_A }] }]);
		expect(prisma.argsOf("rewardAudienceMember.createMany")).toStrictEqual([{ data: [{ tenantId: TENANT_ID, rewardId: REWARD_ID, userId: CUSTOMER_ID }] }]);
	});

	it("stores a referral reward's child with the same images and stores, then links it", async () => {
		await repository.add(
			Reward.create(
				newReward({ referralsEnabled: true, referralPoolTotal: 2, referrerRewardTitle: "Bonus coffee", locationScope: RewardLocationScope.selected([STORE_A]) }),
				NOW,
			),
		);

		expect(prisma.argsOf("reward.create")).toMatchObject([
			{ data: { id: REWARD_ID } },
			{ data: { id: REFERRER_ID, rewardKind: "REFERRER", parentConsumerRewardId: REWARD_ID } },
		]);
		expect(prisma.callsTo("rewardImage.createMany")).toHaveLength(2);
		expect(prisma.callsTo("rewardLocationScope.createMany")).toHaveLength(2);
		expect(prisma.argsOf("reward.updateMany")).toStrictEqual([{ where: { id: REWARD_ID }, data: { referrerRewardId: REFERRER_ID } }]);
	});
});

describe("PrismaRewardRepository.save", () => {
	it("writes a reservation as counter increments, guarded by non-negative stock", async () => {
		prisma.answer("reward.updateMany", { count: 1 });
		const reward = Reward.rehydrate(rewardState("PUBLISHED"));
		reward.reserve(NOW, CUSTOMER_ID, TIERS_OFF);

		await repository.save(reward);

		expect(prisma.argsOf("reward.updateMany")).toMatchObject([
			{
				where: { id: REWARD_ID, status: "PUBLISHED", updatedAt: LOADED_UPDATED_AT, quantityRemaining: { gte: 1 } },
				data: { quantityRemaining: { increment: -1 }, quantityReserved: { increment: 1 } },
			},
		]);
	});

	it("writes an auto-publish only while it is still due, with the review columns", async () => {
		prisma.answer("reward.updateMany", { count: 1 });
		const reward = Reward.rehydrate(rewardState("PENDING_REVIEW"));
		reward.autoPublish(NOW);

		await repository.save(reward);

		const [write] = prisma.argsOf("reward.updateMany");
		expect(write).toMatchObject({ where: { AND: [{ autoPublishAt: NOW }, { autoPublishAt: { lte: NOW } }] }, data: { status: "PUBLISHED", minSpendMinor: null } });
	});

	it("writes a merchant's edit: the definition, the minimum spend, the replaced images and audience, and the referrer child", async () => {
		prisma.answer("reward.updateMany", { count: 1 });
		const reward = Reward.rehydrate(rewardState("DRAFT", { referrer: referrerRow("DRAFT"), referralsEnabled: true, referralPoolTotal: 2, referralPoolRemaining: 2 }));
		reward.revise(
			{ title: "Two coffees", rewardValue: 2, imageFileIds: [NEW_IMAGE], rules: RewardRulesValue.fromStorage(null, 1_000), referrerRewardTitle: "Bonus" },
			MERCHANT,
			NOW,
		);

		await repository.save(reward);

		expect(prisma.argsOf("reward.updateMany")).toMatchObject([
			{ where: { id: REWARD_ID }, data: { title: "Two coffees", minSpendMinor: 1_000 } },
			{ where: { id: REFERRER_ID, status: "DRAFT" }, data: { title: "Bonus" } },
		]);
		expect(prisma.argsOf("rewardImage.updateMany")).toMatchObject([{ where: { rewardId: REWARD_ID } }, { where: { rewardId: REFERRER_ID } }]);
		expect(prisma.argsOf("rewardImage.createMany")).toMatchObject([{ data: [{ fileId: NEW_IMAGE, position: 0 }] }, { data: [{ rewardId: REFERRER_ID }] }]);
	});

	it("replaces the images of a reward without referrals on that reward alone", async () => {
		prisma.answer("reward.updateMany", { count: 1 });
		const reward = Reward.rehydrate(rewardState("DRAFT"));
		reward.revise({ imageFileIds: [NEW_IMAGE] }, MERCHANT, NOW);

		await repository.save(reward);

		expect(prisma.argsOf("rewardImage.updateMany")).toMatchObject([{ where: { rewardId: REWARD_ID } }]);
	});

	it("replaces a reward's chosen customers, reviving returning ones, or drops them all when it is opened to everyone", async () => {
		prisma.answer("reward.updateMany", { count: 1 });
		const chosen = Reward.rehydrate(rewardState("DRAFT", { audience: RewardAudience.selected([REVIEWER_ID]) }));
		chosen.revise({ audience: RewardAudience.selected([CUSTOMER_ID]) }, MERCHANT, NOW);
		const opened = Reward.rehydrate(rewardState("DRAFT", { audience: RewardAudience.selected([REVIEWER_ID]) }));
		opened.revise({ audience: RewardAudience.everyone() }, MERCHANT, NOW);

		await repository.save(chosen);
		await repository.save(opened);

		expect(prisma.argsOf("rewardAudienceMember.updateMany")).toMatchObject([
			{ where: { rewardId: REWARD_ID, isDeleted: false, userId: { notIn: [CUSTOMER_ID] } } },
			{ where: { rewardId: REWARD_ID, isDeleted: true, userId: { in: [CUSTOMER_ID] } } },
			{ where: { rewardId: REWARD_ID, isDeleted: false, userId: { notIn: [] } } },
		]);
		expect(prisma.argsOf("rewardAudienceMember.createMany")).toMatchObject([{ data: [{ userId: CUSTOMER_ID }], skipDuplicates: true }]);
	});

	it("spends a unit of the referral pool on a credit, guarded by a non-negative pool", async () => {
		prisma.answer("reward.updateMany", { count: 1 });
		const reward = Reward.rehydrate(rewardState("PUBLISHED", { referrer: referrerRow("PUBLISHED"), referralsEnabled: true, referralPoolTotal: 2, referralPoolRemaining: 2 }));
		reward.creditReferral(NOW);

		await repository.save(reward);

		const [root] = prisma.argsOf("reward.updateMany");
		expect(root).toMatchObject({ where: { referralPoolRemaining: { gte: 1 } }, data: { referralPoolRemaining: { increment: -1 } } });
	});

	it("answers a reward that changed since it was loaded, or was never stored, as a concurrent modification", async () => {
		prisma.answer("reward.updateMany", { count: 0 });
		const stale = Reward.rehydrate(rewardState("PUBLISHED"));
		stale.reserve(NOW, CUSTOMER_ID, TIERS_OFF);

		await expect(repository.save(stale)).rejects.toBeInstanceOf(ConcurrentModificationError);
		await expect(repository.save(Reward.create(newReward(), NOW))).rejects.toBeInstanceOf(ConcurrentModificationError);
	});

	it("lets a database failure through unchanged", async () => {
		const failure = new Error("connection reset");
		prisma.rejectWith("reward.updateMany", failure);
		const reward = Reward.rehydrate(rewardState("PUBLISHED"));
		reward.reserve(NOW, CUSTOMER_ID, TIERS_OFF);

		await expect(repository.save(reward)).rejects.toBe(failure);
		await expect(repository.saveIfUnchanged(reward)).rejects.toBe(failure);
	});
});

describe("PrismaRewardRepository.saveIfUnchanged", () => {
	/** A published referral reward approved-and-renamed with its child, so both rows are written. */
	function referralReward(): Reward {
		const reward = Reward.rehydrate(
			rewardState("PENDING_REVIEW", { referrer: referrerRow("PENDING_REVIEW"), referralsEnabled: true, referralPoolTotal: 2, referralPoolRemaining: 2 }),
		);
		reward.approve(REVIEWER_ID, epochMs(NOW + 1));
		return reward;
	}

	it("answers false when the reward moved, true when it and its parts were written", async () => {
		prisma.answer("reward.updateMany", { count: 0 }, { count: 1 }, { count: 1 });

		await expect(repository.saveIfUnchanged(referralReward())).resolves.toBe(false);
		await expect(repository.saveIfUnchanged(referralReward())).resolves.toBe(true);
	});

	it("answers a referrer child that moved under its parent as a concurrent modification", async () => {
		prisma.answer("reward.updateMany", { count: 1 }, { count: 0 });

		await expect(repository.saveIfUnchanged(referralReward())).rejects.toBeInstanceOf(ConcurrentModificationError);
	});

	it("lets a database failure writing a part through unchanged", async () => {
		const failure = new Error("connection reset");
		prisma.answer("reward.updateMany", { count: 1 }).rejectWith("rewardImage.updateMany", failure);
		const reward = Reward.rehydrate(rewardState("DRAFT"));
		reward.revise({ imageFileIds: [NEW_IMAGE] }, MERCHANT, NOW);

		await expect(repository.saveIfUnchanged(reward)).rejects.toBe(failure);
	});
});
