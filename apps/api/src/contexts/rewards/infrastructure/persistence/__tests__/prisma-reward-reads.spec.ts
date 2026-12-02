import type { Prisma } from "@prisma/client";
import { AdminPendingRewardListQuerySchema, epochMs, MerchantRewardListQuerySchema, RewardListQuerySchema } from "@workspace/shared";
import { beforeEach, describe, expect, it } from "vitest";

import { TEST_RESOLVE_PUBLIC_URL } from "../../../../../../e2e/support/public-urls";
import { RecordingPrisma } from "../../../../../../e2e/support/recording-prisma";
import { systemActor, type ActorContext } from "../../../../../platform/application/actor-context";
import type { MerchantAccessGrant } from "../../../../../platform/application/ports/authorization.port";
import type { RlsTransactionScope } from "../../../../../platform/infrastructure/unit-of-work/actor-to-rls-context";
import type { TenantDisplayData } from "../../../../tenancy/public-api";
import { TenantDisplayAdapter } from "../../adapters/tenant-display.adapter";
import { MARKETPLACE_REWARDS_READ_OPERATION } from "../../../application/ports/rewards.tokens";
import { PrismaRewardReadRepository } from "../prisma-reward.read-repository";
import { RewardsReadSession } from "../rewards-read-session";
import { buildRewardRow } from "./reward-row.fixture";

const TENANT_ID = "0b6a3c55-2f1d-4e8a-a7b9-5c4d3e2f1a10";
const STORE_ID = "9c4f5d85-2d61-4a6b-8d88-3a4b5c6d7e8f";
const VIEWER = "11111111-1111-4111-8111-111111111111";
const NOW = epochMs(1_786_350_000_000);
const GRANT: MerchantAccessGrant = { tenantId: TENANT_ID, locationScope: "ALL_LOCATIONS", locationIds: [] };
const CUSTOMER: ActorContext = {
	kind: "user",
	userId: VIEWER,
	sessionId: "session-1",
	tenantId: null,
	isSuperAdmin: false,
	accessScope: "tenant",
	impersonatorUserId: null,
	request: { requestId: "req-1", ip: null, userAgent: null, deviceLabel: null, endpoint: null },
};
const JOB: ActorContext = systemActor(MARKETPLACE_REWARDS_READ_OPERATION, "job", null, "a read in a test", null);
const KOPI: TenantDisplayData = { tenantId: TENANT_ID, slug: "kopi", displayName: "Kopi", timeZone: "UTC", logo: null };

/** A reward row with the stores it names (one closed since). */
function responseRow(overrides: object = {}): object {
	return {
		...buildRewardRow(),
		locationScopes: [
			{ locationId: STORE_ID, location: { name: "Bangsar" } },
			{ locationId: VIEWER, location: null },
		],
		...overrides,
	};
}

let prisma: RecordingPrisma;
let reads: PrismaRewardReadRepository;

beforeEach(() => {
	prisma = new RecordingPrisma();
	const session = new RewardsReadSession({
		withRlsContext: <T>(_scope: RlsTransactionScope, work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> => work(prisma.client),
	});
	const tenants = new TenantDisplayAdapter({
		getDisplayData: (): Promise<ReadonlyMap<string, TenantDisplayData>> => Promise.resolve(new Map([[TENANT_ID, KOPI]])),
		listOwnerUserIds: (): Promise<readonly string[]> => Promise.resolve([]),
	});
	reads = new PrismaRewardReadRepository(session, tenants, TEST_RESOLVE_PUBLIC_URL);
});

describe("a merchant's reward catalogue", () => {
	it("pages it newest first, keyset after the first page, naming the stores still open", async () => {
		prisma.answer("reward.count", 2).answer("reward.findMany", [responseRow()]);

		const first = await reads.listTenantRewards(CUSTOMER, GRANT, MerchantRewardListQuerySchema.parse({ limit: "1" }));
		await reads.listTenantRewards(CUSTOMER, GRANT, MerchantRewardListQuerySchema.parse({ limit: "1", cursor: first.nextCursor }));

		expect(first.items).toMatchObject([{ tenantName: "Kopi", locationIds: [STORE_ID], locationNames: ["Bangsar"] }]);
		const [, keysetPage] = prisma.argsOf("reward.findMany");
		expect(keysetPage).toMatchObject({ where: { AND: [{}, { OR: [{ createdAt: { lt: 1_786_300_000_000 } }, { createdAt: 1_786_300_000_000 }] }] } });
	});

	it("counts the catalogue by status and its units left, and finds one reward or none", async () => {
		prisma
			.answer("reward.groupBy", [
				{ status: "PUBLISHED", _count: { _all: 2 }, _sum: { quantityRemaining: 7 } },
				{ status: "DRAFT", _count: { _all: 1 }, _sum: { quantityRemaining: null } },
			])
			.answer("reward.findFirst", responseRow({ locationScopes: [], startDate: BigInt(NOW) }), null);

		await expect(reads.summarizeTenantRewards(CUSTOMER, GRANT)).resolves.toMatchObject({ countsByStatus: { PUBLISHED: 2, DRAFT: 1, DISABLED: 0 }, unitsRemaining: 7 });
		await expect(reads.findTenantReward(CUSTOMER, GRANT, "reward-1")).resolves.toMatchObject({ startDate: NOW, locationIds: [], locationNames: undefined });
		await expect(reads.findTenantReward(CUSTOMER, GRANT, "reward-1")).resolves.toBeNull();
	});
});

describe("the admin review queue", () => {
	it("pages pending rewards oldest first, keyset after the first page, and finds one or none", async () => {
		prisma.answer("reward.count", 2).answer("reward.findMany", [responseRow()]).answer("reward.findFirst", null);

		const first = await reads.listPendingReview(CUSTOMER, AdminPendingRewardListQuerySchema.parse({ limit: "1" }));
		await reads.listPendingReview(CUSTOMER, AdminPendingRewardListQuerySchema.parse({ limit: "1", cursor: first.nextCursor }));

		await expect(reads.findConsumerForReview(CUSTOMER, "reward-1")).resolves.toBeNull();
		const [, keysetPage] = prisma.argsOf("reward.findMany");
		expect(keysetPage).toMatchObject({ where: { AND: [{ status: "PENDING_REVIEW" }, { OR: [{ createdAt: { gt: 1_786_300_000_000 } }, {}] }] } });
	});

	it("lists the rewards due for auto-publish after the last one seen", async () => {
		prisma.answer("reward.findMany", [
			{ id: "reward-1", autoPublishAt: BigInt(NOW) },
			{ id: "reward-2", autoPublishAt: null },
		]);

		await expect(reads.listDueForAutoPublish(JOB, NOW, 10, null)).resolves.toStrictEqual([{ rewardId: "reward-1", autoPublishAt: NOW }]);
		await reads.listDueForAutoPublish(JOB, NOW, 10, { rewardId: "reward-1", autoPublishAt: NOW });

		const [, after] = prisma.argsOf("reward.findMany");
		expect(after).toMatchObject({ where: { AND: [{ status: "PENDING_REVIEW" }, { OR: [{ autoPublishAt: { gt: NOW } }, { autoPublishAt: NOW, id: { gt: "reward-1" } }] }] } });
	});
});

describe("the marketplace", () => {
	it("shows a signed-out visitor only rewards for everyone, filtered and searched, by expiry", async () => {
		prisma.answer("reward.count", 1).answer("reward.findMany", [responseRow()]);

		await reads.listMarketplace(
			JOB,
			RewardListQuerySchema.parse({ sort: "expiryDate", search: "coffee", filter: { category: { eq: "cafe" }, city: { eq: "MELAKA" }, tenantId: { eq: TENANT_ID } } }),
			{ kind: "off" },
		);

		const [count] = prisma.argsOf("reward.count");
		expect(count).toMatchObject({
			where: {
				AND: [
					{ status: "PUBLISHED" },
					{},
					{ audienceType: "EVERYONE" },
					{},
					{ category: { equals: "cafe" } },
					{ tenant: { merchantProfile: { city: { equals: "MELAKA" } } } },
					{ tenantId: { equals: TENANT_ID } },
					{ OR: [{ title: { contains: "coffee" } }, { description: { contains: "coffee" } }] },
				],
			},
		});
		const [rows] = prisma.argsOf("reward.findMany");
		expect(rows).toMatchObject({ orderBy: [{ expiryDate: "asc" }, { id: "asc" }] });
	});

	it("narrows a tiered customer to the tiers they reach, or lists the ones they reach before the locked ones", async () => {
		prisma.answer("reward.count", 1).answer("reward.findMany", [responseRow()]);

		await reads.listMarketplace(CUSTOMER, RewardListQuerySchema.parse({}), { kind: "on", tier: "SILVER" });
		await reads.listMarketplace(CUSTOMER, RewardListQuerySchema.parse({ includeLocked: "true" }), { kind: "on", tier: "SILVER" });

		const [narrowed, claimable, locked] = prisma.argsOf("reward.count");
		expect(narrowed).toMatchObject({
			where: { AND: [{}, {}, { OR: [{ audienceType: "EVERYONE" }, { audienceMembers: { some: { userId: VIEWER } } }] }, { minimumTier: { in: ["BRONZE", "SILVER"] } }] },
		});
		expect(claimable).toMatchObject({ where: { AND: [{}, { minimumTier: { in: ["BRONZE", "SILVER"] } }] } });
		expect(locked).toMatchObject({ where: { AND: [{}, { minimumTier: { notIn: ["BRONZE", "SILVER"] } }] } });
	});

	it("finds one published reward the viewer may see, or none", async () => {
		prisma.answer("reward.findFirst", responseRow(), null);

		await expect(reads.findPublished(JOB, "reward-1")).resolves.toMatchObject({ tenantName: "Kopi" });
		await expect(reads.findPublished(CUSTOMER, "reward-1")).resolves.toBeNull();
	});
});
