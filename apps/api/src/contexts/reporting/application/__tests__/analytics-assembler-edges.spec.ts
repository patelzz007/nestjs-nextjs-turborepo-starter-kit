import { DAY_MS } from "@workspace/shared";
import { describe, expect, it } from "vitest";

import { systemActor } from "../../../../platform/application/actor-context";
import { ALL_ANALYTICS_LOCATIONS, selectedAnalyticsLocations } from "../../domain/value-objects/analytics-scope.value-object";
import { actorUserIdOf } from "../assemblers/analytics-actor";
import { AnalyticsReferenceMissingError } from "../assemblers/weekly-analytics.assembler";
import { userActor } from "./fakes/analytics-actors";
import { HARNESS_NOW, HARNESS_ORG_ID, HARNESS_STORE_ID, reportingHarness } from "./fakes/reporting-harness";

const CUSTOMER_ID = "c1b2c3d4-0000-4000-8000-000000000002";
const ADMIN_ID = "a1b2c3d4-0000-4000-8000-000000000001";
const JONKER_ID = "9f8e7d6c-5b4a-4392-8170-6f5e4d3c2b1a";
const MALL_ID = "3e4f5a6b-7c8d-4e9f-a0b1-c2d3e4f5a6b7";
const MISSING_TENANT_ID = "0a0b0c0d-0e0f-4a1b-8c2d-3e4f5a6b7c8d";

describe("actorUserIdOf", () => {
	it("records the human a system operation acts for", () => {
		expect(actorUserIdOf(systemActor("reporting.platform_analytics.read", "job", null, "weekly digest", ADMIN_ID))).toBe(ADMIN_ID);
	});
});

describe("WeeklyAnalyticsAssembler.merchantAnalytics", () => {
	it("leaves the sales unfiltered by store for a merchant-wide scope and dates its first bill", async () => {
		const harness = reportingHarness();
		harness.sales.firstPaid = HARNESS_NOW - DAY_MS;

		const analytics = await harness.weekly.merchantAnalytics(HARNESS_ORG_ID, ALL_ANALYTICS_LOCATIONS, {});

		expect(harness.sales.aggregateScopes).toContainEqual({ tenantId: HARNESS_ORG_ID, locationIds: undefined });
		expect(analytics.sales.firstBillAt).toBe(HARNESS_NOW - DAY_MS);
	});

	it("fails loudly when the merchant cannot be loaded", async () => {
		await expect(reportingHarness().weekly.merchantAnalytics(MISSING_TENANT_ID, ALL_ANALYTICS_LOCATIONS, {})).rejects.toThrow(
			new AnalyticsReferenceMissingError("tenant", MISSING_TENANT_ID),
		);
	});

	it("fails loudly when a top reward has no title to show", async () => {
		const harness = reportingHarness();
		harness.activity.merchantClaims = [{ claimedAt: HARNESS_NOW - DAY_MS, rewardId: "reward-gone" }];

		await expect(harness.weekly.merchantAnalytics(HARNESS_ORG_ID, selectedAnalyticsLocations([HARNESS_STORE_ID]), {})).rejects.toMatchObject({
			name: "AnalyticsReferenceMissingError",
			message: "Analytics row references reward reward-gone, which could not be loaded",
		});
	});
});

describe("WeeklyAnalyticsAssembler.customerAnalytics spending", () => {
	it("lists where the customer spent and folds the merchants into categories, the biggest first", async () => {
		const harness = reportingHarness();
		harness.sales.groups = [
			{ tenantId: HARNESS_ORG_ID, totalMinor: 3_000, bills: 2 },
			{ tenantId: JONKER_ID, totalMinor: 1_000, bills: 1 },
			{ tenantId: MALL_ID, totalMinor: 5_000, bills: 1 },
		];
		harness.sales.summaries = new Map([
			[HARNESS_ORG_ID, { name: "Brew & Bean", category: "cafe" }],
			[JONKER_ID, { name: "Jonker", category: "cafe" }],
			[MALL_ID, { name: "Mall", category: "retail" }],
		]);

		const { spending } = await harness.weekly.customerAnalytics(userActor(CUSTOMER_ID), {});

		expect(harness.sales.summaryCalls).toEqual([{ tenantIds: [HARNESS_ORG_ID, JONKER_ID, MALL_ID], actorUserId: CUSTOMER_ID }]);
		expect(spending.byMerchant.map((merchant) => merchant.merchantName)).toEqual(["Brew & Bean", "Jonker", "Mall"]);
		expect(spending.byCategory).toEqual([
			{ category: "retail", totalMinor: 5_000, visits: 1 },
			{ category: "cafe", totalMinor: 4_000, visits: 3 },
		]);
	});

	it("fails loudly when a merchant the customer paid cannot be named", async () => {
		const harness = reportingHarness();
		harness.sales.groups = [{ tenantId: MISSING_TENANT_ID, totalMinor: 1_000, bills: 1 }];

		await expect(harness.weekly.customerAnalytics(userActor(CUSTOMER_ID), {})).rejects.toBeInstanceOf(AnalyticsReferenceMissingError);
	});
});

describe("AnalyticsDashboardAssembler edges", () => {
	it("dates the merchant's first bill when there is one", async () => {
		const harness = reportingHarness();
		harness.facts.firstBill = HARNESS_NOW - DAY_MS;

		const { dashboard } = await harness.dashboards.merchantDashboard(HARNESS_ORG_ID, ALL_ANALYTICS_LOCATIONS, {});

		expect(dashboard.firstBillAt).toBe(HARNESS_NOW - DAY_MS);
	});

	it("orders merchants of equal spend by name and categories by spend", async () => {
		const harness = reportingHarness();
		harness.breakdowns.merchantBuckets = [
			{ tenantId: JONKER_ID, startMs: HARNESS_NOW - DAY_MS, salesMinor: 2_000, bills: 1 },
			{ tenantId: HARNESS_ORG_ID, startMs: HARNESS_NOW - DAY_MS, salesMinor: 2_000, bills: 1 },
			{ tenantId: MALL_ID, startMs: HARNESS_NOW - DAY_MS, salesMinor: 1_000, bills: 1 },
		];
		harness.sales.summaries = new Map([
			[HARNESS_ORG_ID, { name: "Brew & Bean", category: "retail" }],
			[JONKER_ID, { name: "Jonker", category: "cafe" }],
			[MALL_ID, { name: "Mall", category: "retail" }],
		]);

		const dashboard = await harness.dashboards.customerDashboard(userActor(CUSTOMER_ID), {});

		expect(dashboard.spendingByMerchant.map((merchant) => merchant.merchantName)).toEqual(["Brew & Bean", "Jonker", "Mall"]);
		expect(dashboard.spendingByCategory.map((category) => [category.category, category.totalMinor])).toEqual([
			["retail", 3_000],
			["cafe", 2_000],
		]);
	});
});
