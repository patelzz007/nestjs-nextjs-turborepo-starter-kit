import { Prisma } from "@prisma/client";
import { beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";

import { interpolatedSql, RecordingPrisma } from "../../../../../../e2e/support/recording-prisma";
import { createTestTypedConfig } from "../../../../../../e2e/support/test-api-env";
import type { SystemDatabaseContext } from "../../../../../prisma/tenant-context";
import type { TenantTransactionService } from "../../../../../prisma/tenant-transaction.service";
import type { AnalyticsScope, AnalyticsWindow, TenantAnalyticsScope } from "../../../domain/value-objects/analytics-scope.value-object";
import { AnalyticsAggregateRowMissingError, AnalyticsQueryTimeoutError, AnalyticsSqlRunner } from "../analytics-sql";
import { PrismaAnalyticsBreakdownReadRepository } from "../prisma-analytics-breakdown.read-repository";
import { PrismaAnalyticsFactsReadRepository } from "../prisma-analytics-facts.read-repository";
import { PrismaRewardActivityReadRepository } from "../prisma-reward-activity.read-repository";
import { PrismaSalesReadRepository, SALES_MERCHANT_SUMMARY_OPERATION } from "../prisma-sales.read-repository";

const TENANT = "11111111-1111-4111-8111-111111111111";
const USER = "22222222-2222-4222-8222-222222222222";
const STORE = "33333333-3333-4333-8333-333333333333";
const REWARD = "44444444-4444-4444-8444-444444444444";
const FROM = 1_800_000_000_000;
const TO = 1_800_604_800_000;
const RANGE = { fromMs: FROM, toMs: TO };
const PREVIOUS = { fromMs: FROM - (TO - FROM), toMs: FROM };
const WINDOW: AnalyticsWindow = { ...RANGE, timeZone: "Asia/Kuala_Lumpur", interval: "day" };
const INCLUSIVE = { gte: FROM, lte: TO };
const PERIODS = { current: INCLUSIVE, previous: { gte: PREVIOUS.fromMs, lte: PREVIOUS.toMs }, timeZone: "UTC" };
const PLATFORM: AnalyticsScope = { kind: "platform" };
const CUSTOMER: AnalyticsScope = { kind: "customer", userId: USER };
const ALL_STORES: TenantAnalyticsScope = { kind: "tenant", tenantId: TENANT, locationScope: { kind: "ALL_LOCATIONS" } };
const ONE_STORE: TenantAnalyticsScope = { kind: "tenant", tenantId: TENANT, locationScope: { kind: "SELECTED_LOCATIONS", locationIds: [STORE] } };
const SET_TIMEOUT = "SELECT set_config('statement_timeout', ?, true)";
const CountRowSchema = z.object({ n: z.number() });

/** A raw query Postgres failed with `code` (`57014`: cancelled by `statement_timeout`). */
function rawQueryFailure(code: string): Prisma.PrismaClientKnownRequestError {
	return new Prisma.PrismaClientKnownRequestError("Raw query failed", {
		code: "P2010",
		clientVersion: "test",
		meta: { driverAdapterError: { name: "DriverAdapterError", cause: { code, kind: "postgres" } } },
	});
}

let prisma: RecordingPrisma;
let sessions: string[];
let runner: AnalyticsSqlRunner;

beforeEach(() => {
	prisma = new RecordingPrisma();
	sessions = [];
	const transactions: Pick<TenantTransactionService, "withBoundSession" | "withSystemOperation"> = {
		withBoundSession: <T>(reason: string, work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> => {
			sessions.push(`bound:${reason}`);
			return work(prisma.client);
		},
		withSystemOperation: <T>(context: SystemDatabaseContext, work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> => {
			sessions.push(`system:${context.operation}`);
			return work(prisma.client);
		},
	};
	runner = new AnalyticsSqlRunner(transactions, createTestTypedConfig());
});

describe("AnalyticsSqlRunner", () => {
	it("runs a caller's aggregate in its bound session and a platform one as the analytics operation, each under the statement timeout", async () => {
		prisma.answer("$queryRaw", [], [{ n: 1 }]);

		await expect(runner.rowsFor(CUSTOMER, CountRowSchema, Prisma.sql`SELECT 1 AS n`)).resolves.toStrictEqual([{ n: 1 }]);
		await expect(runner.rowFor(ALL_STORES, CountRowSchema, Prisma.sql`SELECT 1 AS n`)).resolves.toStrictEqual({ n: 1 });
		await expect(runner.rowsFor(PLATFORM, CountRowSchema, Prisma.sql`SELECT 1 AS n`)).resolves.toStrictEqual([{ n: 1 }]);
		await expect(runner.rowFor(PLATFORM, CountRowSchema, Prisma.sql`SELECT 1 AS n`)).resolves.toStrictEqual({ n: 1 });

		expect(sessions).toStrictEqual([
			"bound:Analytics aggregate",
			"bound:Analytics aggregate",
			"system:reporting.platform_analytics.read",
			"system:reporting.platform_analytics.read",
		]);
		const [setTimeout] = prisma.sqlOf("$queryRaw");
		expect(setTimeout).toBe(SET_TIMEOUT);
	});

	it("refuses an aggregate that returned no row, in either session", async () => {
		await expect(runner.row(CountRowSchema, Prisma.sql`SELECT 1 AS n`)).rejects.toBeInstanceOf(AnalyticsAggregateRowMissingError);
		await expect(runner.rowFor(PLATFORM, CountRowSchema, Prisma.sql`SELECT 1 AS n`)).rejects.toBeInstanceOf(AnalyticsAggregateRowMissingError);
	});

	it("turns a statement timeout into a 503, and lets every other failure through", async () => {
		const timeout = rawQueryFailure("57014");
		const uniqueViolation = rawQueryFailure("23505");

		prisma.rejectWith("$queryRaw", timeout);
		await expect(runner.rows(CountRowSchema, Prisma.sql`SELECT 1`)).rejects.toBeInstanceOf(AnalyticsQueryTimeoutError);
		prisma.rejectWith("$queryRaw", uniqueViolation);
		await expect(runner.rows(CountRowSchema, Prisma.sql`SELECT 1`)).rejects.toBe(uniqueViolation);
		prisma.reset();
		prisma.answer("$queryRaw", [], [{ n: "not a number" }]);
		await expect(runner.rows(CountRowSchema, Prisma.sql`SELECT 1`)).rejects.toBeInstanceOf(z.ZodError);
	});

	it("runs a repository's own reads in the caller's session or as a system operation", async () => {
		await runner.callerRead("Own read", (tx) => tx.reward.count());
		await runner.systemRead({ operation: SALES_MERCHANT_SUMMARY_OPERATION, reason: "names", actorUserId: null }, (tx) => tx.tenant.count());

		expect(sessions).toStrictEqual(["bound:Own read", `system:${SALES_MERCHANT_SUMMARY_OPERATION}`]);
	});
});

describe("PrismaSalesReadRepository", () => {
	it("reads a caller's sales in their session and the platform's as the analytics operation", async () => {
		const sales = new PrismaSalesReadRepository(runner);
		prisma.answer("rewardSale.aggregate", { _min: { paidAt: BigInt(FROM) } }, { _min: { paidAt: null } }, { _min: { paidAt: null } }, { _min: { paidAt: null } });

		await expect(sales.firstPaidAt({ tenantId: TENANT })).resolves.toBe(FROM);
		await expect(sales.firstPaidAt({ userId: USER })).resolves.toBeNull();
		await sales.firstPaidAt({ locationIds: [STORE] });
		await sales.firstPaidAt({});

		expect(sessions.map((session: string): string => session.split(":").at(0) ?? "")).toStrictEqual(["bound", "bound", "bound", "system"]);
		expect(prisma.argsOf("rewardSale.aggregate")).toMatchObject([
			{ where: { tenantId: TENANT } },
			{ where: { userId: USER } },
			{ where: { locationId: { in: [STORE] } } },
			{ where: { isDeleted: false, currency: "MYR" } },
		]);
	});

	it("totals paid bills, treating no bills as zero", async () => {
		const sales = new PrismaSalesReadRepository(runner);
		prisma.answer("rewardSale.aggregate", { _sum: { billTotalMinor: 1_250n }, _count: { _all: 3 } }, { _sum: { billTotalMinor: null }, _count: { _all: 0 } });

		await expect(sales.aggregate({ tenantId: TENANT }, INCLUSIVE)).resolves.toStrictEqual({ totalMinor: 1_250, bills: 3 });
		await expect(sales.aggregate({}, INCLUSIVE)).resolves.toStrictEqual({ totalMinor: 0, bills: 0 });
		const [first] = prisma.argsOf("rewardSale.aggregate");
		expect(first).toMatchObject({ where: { paidAt: { gte: FROM, lte: TO } } });
	});

	it("groups paid bills by week, narrowing to the scope's tenant, stores and customer", async () => {
		const sales = new PrismaSalesReadRepository(runner);
		prisma.answer("$queryRaw", [{ week_start_ms: BigInt(FROM), total_minor: 900n, bills: 2 }]);

		await expect(sales.listWeeklyTotals({ tenantId: TENANT, locationIds: [STORE], userId: USER }, INCLUSIVE, "UTC")).resolves.toStrictEqual([
			{ weekStartMs: FROM, totalMinor: 900, bills: 2 },
		]);
		await sales.listWeeklyTotals({}, INCLUSIVE, "UTC");

		const [scoped = "", platform = ""] = prisma.callsTo("$queryRaw").map((args): string => interpolatedSql(args).join(" | "));
		expect(scoped).toContain(`"tenantId" = ?`);
		expect(scoped).toContain(`"locationId" = ANY(?::text[])`);
		expect(scoped).toContain(`"userId" = ?`);
		expect(platform).not.toContain(`"tenantId" = ?`);
	});

	it("groups sales by merchant (optionally the top few) and counts the merchants that sold", async () => {
		const sales = new PrismaSalesReadRepository(runner);
		prisma.answer("rewardSale.groupBy", [
			{ tenantId: TENANT, _sum: { billTotalMinor: 500n }, _count: { _all: 1 } },
			{ tenantId: USER, _sum: { billTotalMinor: null }, _count: { _all: 0 } },
		]);

		await expect(sales.groupByTenant({}, INCLUSIVE, 5)).resolves.toStrictEqual([
			{ tenantId: TENANT, totalMinor: 500, bills: 1 },
			{ tenantId: USER, totalMinor: 0, bills: 0 },
		]);
		await sales.groupByTenant({ tenantId: TENANT }, INCLUSIVE);
		await expect(sales.countTenants(INCLUSIVE)).resolves.toBe(2);
		const [top, all] = prisma.argsOf("rewardSale.groupBy");
		expect(top).toMatchObject({ take: 5 });
		expect(all).not.toHaveProperty("take");
	});

	it("names the merchants of a breakdown, with a known business category or none", async () => {
		const sales = new PrismaSalesReadRepository(runner);
		prisma.answer("tenant.findMany", [
			{ id: TENANT, displayName: "Kopi", merchantProfile: { category: "cafe" } },
			{ id: USER, displayName: "Odd", merchantProfile: { category: "RETIRED_CATEGORY" } },
			{ id: STORE, displayName: "Bare", merchantProfile: null },
		]);

		await expect(sales.listMerchantSummaries([], null)).resolves.toStrictEqual(new Map());
		await expect(sales.listMerchantSummaries([TENANT, USER, STORE], USER)).resolves.toStrictEqual(
			new Map([
				[TENANT, { name: "Kopi", category: "cafe" }],
				[USER, { name: "Odd", category: null }],
				[STORE, { name: "Bare", category: null }],
			]),
		);
		expect(sessions).toStrictEqual([`system:${SALES_MERCHANT_SUMMARY_OPERATION}`]);
	});
});

describe("PrismaRewardActivityReadRepository", () => {
	it("counts a merchant's rewards, narrowed to published, created or reviewed ones and to its stores", async () => {
		const activity = new PrismaRewardActivityReadRepository(runner);
		prisma.answer("reward.count", 4);

		await expect(activity.countRewards({ tenantId: TENANT, locationScope: { kind: "ALL_LOCATIONS" }, publishedOnly: false })).resolves.toBe(4);
		await activity.countRewards({ tenantId: TENANT, locationScope: ONE_STORE.locationScope, publishedOnly: true, createdIn: INCLUSIVE, reviewedIn: INCLUSIVE });

		expect(prisma.argsOf("reward.count")).toStrictEqual([
			{ where: { AND: [{ tenantId: TENANT, isDeleted: false, rewardKind: "CONSUMER" }, {}] } },
			{
				where: {
					AND: [
						{ tenantId: TENANT, isDeleted: false, rewardKind: "CONSUMER" },
						{ OR: [{ locationScopeType: "ALL_LOCATIONS" }, { locationScopes: { some: { locationId: { in: [STORE] } } } }] },
					],
					status: "PUBLISHED",
					createdAt: { gte: FROM, lte: TO },
					reviewedAt: { gte: FROM, lte: TO },
				},
			},
		]);
	});

	it("compares a merchant's claims and redemptions, by week and by top reward", async () => {
		const activity = new PrismaRewardActivityReadRepository(runner);
		prisma.answer(
			"$queryRaw",
			[{ claims_current: 3, claims_previous: 1, redemptions_current: 2, redemptions_previous: 0 }],
			[{ week_start_ms: BigInt(FROM), claims: 3, redemptions: 2 }],
			[{ rewardId: REWARD, claims: 3, redemptions: 2 }],
		);

		await expect(activity.merchantActivity(TENANT, PERIODS, ONE_STORE.locationScope, 5)).resolves.toStrictEqual({
			claims: { current: 3, previous: 1 },
			redemptions: { current: 2, previous: 0 },
			weeks: [{ weekStartMs: FROM, claims: 3, redemptions: 2 }],
			topRewards: [{ rewardId: REWARD, claims: 3, redemptions: 2 }],
		});
	});

	it("counts a merchant's referrals and names its rewards", async () => {
		const activity = new PrismaRewardActivityReadRepository(runner);
		prisma.answer("rewardReferral.count", 6).answer("reward.findMany", [{ id: REWARD, title: "Free coffee" }]);

		await expect(activity.countMerchantReferrals(TENANT, INCLUSIVE, { kind: "ALL_LOCATIONS" })).resolves.toBe(6);
		await expect(activity.listRewardTitles(TENANT, [REWARD])).resolves.toStrictEqual([{ id: REWARD, title: "Free coffee" }]);
		expect(prisma.argsOf("rewardReferral.count")).toStrictEqual([
			{ where: { isDeleted: false, createdAt: { gte: FROM, lte: TO }, reward: { AND: [{ tenantId: TENANT, isDeleted: false }, {}] } } },
		]);
	});

	it("compares a customer's claims by status (absent statuses as zero), weeks and referrals", async () => {
		const activity = new PrismaRewardActivityReadRepository(runner);
		prisma.answer(
			"$queryRaw",
			[{ status: "PENDING", current: 2, previous: 1 }],
			[{ week_start_ms: BigInt(FROM), claims: 2, redemptions: 0 }],
			[{ sent_current: 1, sent_previous: 0, credited_current: 1, credited_previous: 0 }],
		);

		await expect(activity.customerActivity(USER, PERIODS)).resolves.toStrictEqual({
			claimsByStatus: { PENDING: { current: 2, previous: 1 }, REDEEMED: { current: 0, previous: 0 }, EXPIRED: { current: 0, previous: 0 } },
			weeks: [{ weekStartMs: FROM, claims: 2, redemptions: 0 }],
			referralsSent: { current: 1, previous: 0 },
			referralsCredited: { current: 1, previous: 0 },
		});
	});
});

describe("PrismaAnalyticsFactsReadRepository", () => {
	it("reads every bucket of a window with its sales, claims and redemptions", async () => {
		const facts = new PrismaAnalyticsFactsReadRepository(runner);
		prisma.answer(
			"$queryRaw",
			[],
			[{ start_ms: BigInt(FROM), end_ms: BigInt(TO), is_partial: false, sales_minor: 900n, bills: 2, average_bill_minor: 450n, claims: 1, redemptions: 1 }],
		);

		await expect(facts.activitySeries(ALL_STORES, WINDOW)).resolves.toStrictEqual([
			{ startMs: FROM, endMs: TO, isPartial: false, salesMinor: 900, bills: 2, averageBillMinor: 450, claims: 1, redemptions: 1 },
		]);
	});

	it("totals a range against the previous one", async () => {
		const facts = new PrismaAnalyticsFactsReadRepository(runner);
		prisma.answer(
			"$queryRaw",
			[],
			[
				{
					sales_minor: 900n,
					bills: 2,
					average_bill_minor: 450n,
					customers: 2,
					merchants: 1,
					claims: 3,
					redemptions: 1,
					previous_sales_minor: 0n,
					previous_bills: 0,
					previous_average_bill_minor: 0n,
					previous_customers: 0,
					previous_merchants: 0,
					previous_claims: 0,
					previous_redemptions: 0,
				},
			],
		);

		await expect(facts.activityTotals(PLATFORM, RANGE, PREVIOUS)).resolves.toStrictEqual({
			current: { salesMinor: 900, bills: 2, averageBillMinor: 450, customers: 2, merchants: 1, claims: 3, redemptions: 1 },
			previous: { salesMinor: 0, bills: 0, averageBillMinor: 0, customers: 0, merchants: 0, claims: 0, redemptions: 0 },
		});
	});

	it("finds the first bill ever, or none", async () => {
		const facts = new PrismaAnalyticsFactsReadRepository(runner);
		prisma.answer("$queryRaw", [], [{ first_paid_at: BigInt(FROM) }], [], [{ first_paid_at: null }]);

		await expect(facts.firstBillAt(CUSTOMER)).resolves.toBe(FROM);
		await expect(facts.firstBillAt(CUSTOMER)).resolves.toBeNull();
	});

	it("splits buyers into new and returning, per bucket and over two ranges", async () => {
		const facts = new PrismaAnalyticsFactsReadRepository(runner);
		prisma.answer(
			"$queryRaw",
			[],
			[{ start_ms: BigInt(FROM), new_customers: 2, returning_customers: 1 }],
			[],
			[{ new_customers: 2, returning_customers: 1, previous_new_customers: 1, previous_returning_customers: 0 }],
		);

		await expect(facts.customerCohortSeries(ONE_STORE, WINDOW)).resolves.toStrictEqual([{ startMs: FROM, newCustomers: 2, returningCustomers: 1 }]);
		await expect(facts.customerCohortTotals(ONE_STORE, RANGE, PREVIOUS)).resolves.toStrictEqual({
			current: { newCustomers: 2, returningCustomers: 1 },
			previous: { newCustomers: 1, returningCustomers: 0 },
		});
	});

	it("counts a customer's claims by status and their referral totals", async () => {
		const facts = new PrismaAnalyticsFactsReadRepository(runner);
		prisma.answer(
			"$queryRaw",
			[],
			[{ status: "REDEEMED", claims: 4 }],
			[],
			[{ sent: 2, credited: 1, rewards_earned: 1, previous_sent: 0, previous_credited: 0, previous_rewards_earned: 0 }],
		);

		await expect(facts.customerClaimStatuses(USER, RANGE)).resolves.toStrictEqual([{ status: "REDEEMED", claims: 4 }]);
		await expect(facts.customerReferralTotals(USER, RANGE, PREVIOUS)).resolves.toStrictEqual({
			current: { sent: 2, credited: 1, rewardsEarned: 1 },
			previous: { sent: 0, credited: 0, rewardsEarned: 0 },
		});
	});
});

describe("PrismaAnalyticsBreakdownReadRepository", () => {
	it("breaks sales down by store, every store of an all-stores scope or only the chosen ones", async () => {
		const breakdown = new PrismaAnalyticsBreakdownReadRepository(runner);
		prisma.answer("$queryRaw", [], [{ locationId: STORE, name: "Bangsar", city: "KUALA_LUMPUR", sales_minor: 900n, bills: 2, average_bill_minor: 450n, redemptions: 1 }]);

		await expect(breakdown.byStore(ALL_STORES, RANGE)).resolves.toStrictEqual([
			{ locationId: STORE, name: "Bangsar", city: "KUALA_LUMPUR", salesMinor: 900, bills: 2, averageBillMinor: 450, redemptions: 1 },
		]);
		await breakdown.byStore(ONE_STORE, RANGE);

		const statements = prisma.sqlOf("$queryRaw").filter((sql: string): boolean => sql !== SET_TIMEOUT);
		expect(statements.map((sql: string): boolean => sql.includes("l.id = ANY(?::text[])"))).toStrictEqual([false, true]);
	});

	it("breaks activity down by reward, redemption method and customer tier", async () => {
		const breakdown = new PrismaAnalyticsBreakdownReadRepository(runner);
		prisma.answer(
			"$queryRaw",
			[],
			[{ rewardId: REWARD, title: "Free coffee", claims: 3, redemptions: 1 }],
			[],
			[{ method: "SCAN", redemptions: 2 }],
			[],
			[{ tier: "GOLD", redemptions: 1 }],
		);

		await expect(breakdown.byReward(ALL_STORES, RANGE, 5)).resolves.toStrictEqual([{ rewardId: REWARD, title: "Free coffee", claims: 3, redemptions: 1 }]);
		await expect(breakdown.byRedemptionMethod(PLATFORM, RANGE)).resolves.toStrictEqual([{ method: "SCAN", redemptions: 2 }]);
		await expect(breakdown.byCustomerTier(ALL_STORES, RANGE)).resolves.toStrictEqual([{ tier: "GOLD", redemptions: 1 }]);
	});

	it("breaks platform sales down by merchant, category, city and merchant bucket", async () => {
		const breakdown = new PrismaAnalyticsBreakdownReadRepository(runner);
		prisma.answer(
			"$queryRaw",
			[],
			[{ tenantId: TENANT, name: "Kopi", category: null, sales_minor: 900n, bills: 2, average_bill_minor: 450n }],
			[],
			[{ category: "cafe", sales_minor: 900n, bills: 2, merchants: 1 }],
			[],
			[{ city: null, sales_minor: 900n, bills: 2, merchants: 1 }],
			[],
			[{ tenantId: TENANT, start_ms: BigInt(FROM), sales_minor: 900n, bills: 2 }],
		);

		await expect(breakdown.byMerchant(PLATFORM, RANGE, 10)).resolves.toStrictEqual([
			{ tenantId: TENANT, name: "Kopi", category: null, salesMinor: 900, bills: 2, averageBillMinor: 450 },
		]);
		await expect(breakdown.byCategory(PLATFORM, RANGE)).resolves.toStrictEqual([{ category: "cafe", salesMinor: 900, bills: 2, merchants: 1 }]);
		await expect(breakdown.byCity(PLATFORM, RANGE)).resolves.toStrictEqual([{ city: null, salesMinor: 900, bills: 2, merchants: 1 }]);
		await expect(breakdown.merchantBucketSales(PLATFORM, WINDOW)).resolves.toStrictEqual([{ tenantId: TENANT, startMs: FROM, salesMinor: 900, bills: 2 }]);
	});
});
