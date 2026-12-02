// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import type * as ServerApi from "@workspace/client/lib/api/server-api";
import { failedQuery, httpFailure } from "@workspace/client/testing/server-query";
import { pageExit } from "@workspace/client/testing/navigation";
import { LIST_SLOT_INDEX, MERCHANT_TERMINALS_PAGE_SIZE } from "@workspace/shared";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { API_KEY_COUNT_PAGE_SIZE, toApiKeyListQuery } from "@/contexts/pos/lib/api-keys/api-key-summary";
import { TWO_STORE_CONTEXT, STORE_A_LOCATION } from "@/testing/tenant-context";
import { testEnvelope } from "@/testing/envelope";

import MerchantAnalyticsPage from "../analytics/page";
import MerchantApiKeysPage from "../api-keys/page";
import TenantDashboardPage from "../dashboard/page";
import MerchantRedemptionsPage from "../redemptions/page";
import MerchantEditRewardPage from "../rewards/[rewardId]/edit/page";
import MerchantRewardDetailPage from "../rewards/[rewardId]/page";
import MerchantCreateRewardPage from "../rewards/new/page";
import MerchantRewardsPage from "../rewards/page";
import MerchantTerminalsPage from "../terminals/page";

type Query = (input: object) => Promise<object>;

const { guardTenantPage, flagOn, scope, loadTenantContext, queries, views } = vi.hoisted(() => ({
	guardTenantPage: vi.fn<(tenantSlug: string, route: string) => Promise<React.JSX.Element | null>>(),
	flagOn: vi.fn<(tenantSlug: string, key: string) => Promise<boolean>>(),
	scope: vi.fn<(tenantSlug: string) => Promise<object>>(),
	loadTenantContext: vi.fn<(tenantSlug: string) => Promise<object | undefined>>(),
	queries: {
		analytics: vi.fn<Query>(),
		redemptions: vi.fn<Query>(),
		terminals: vi.fn<Query>(),
		terminalSettings: vi.fn<Query>(),
		apiKeys: vi.fn<Query>(),
		reward: vi.fn<Query>(),
	},
	/** Every client view records what the server page handed it, by name. */
	views: vi.fn<(name: string, props: object) => void>(),
}));

/** A client view stand-in that records its props under `name`. */
function probe(name: string): (props: object) => React.JSX.Element {
	return (props: object): React.JSX.Element => {
		views(name, props);
		return <p>{name}</p>;
	};
}

vi.mock("@/contexts/tenancy/lib/tenant/tenant-page-guard", () => ({ guardTenantPage }));
vi.mock("@/lib/server/feature-flag-bundle", () => ({ isMerchantFeatureEnabled: flagOn }));
vi.mock("@/contexts/tenancy/lib/tenant/server-location-scope", () => ({ loadServerLocationScope: scope }));
vi.mock("@/lib/merchant-server-api", () => ({ loadTenantContext }));
vi.mock("@/contexts/tenancy/lib/tenant/tenant-server-caller", () => ({
	loadTenantServerCaller: (): Promise<object> =>
		Promise.resolve({
			tenants: {
				analyticsDashboard: { query: queries.analytics },
				redemptions: { query: queries.redemptions },
				terminals: { list: { query: queries.terminals }, settings: { query: queries.terminalSettings } },
				apiKeys: { list: { query: queries.apiKeys } },
				rewards: { get: { query: queries.reward } },
			},
		}),
}));
vi.mock("@workspace/client/lib/api/server-api", async (importOriginal) => {
	const { withTestFailureClassifier } = await import("@workspace/client/testing/server-query");
	return withTestFailureClassifier(await importOriginal<typeof ServerApi>());
});
vi.mock("next/navigation", async (importOriginal) => {
	const { withNavigationSignals } = await import("@workspace/client/testing/navigation");
	return withNavigationSignals(await importOriginal<typeof import("next/navigation")>());
});
vi.mock("@/contexts/reporting/components/merchant-analytics-page-view", () => ({ MerchantAnalyticsPageView: probe("analytics") }));
vi.mock("@/contexts/pos/components/redemptions/merchant-redemptions-page-view", () => ({ MerchantRedemptionsPageView: probe("redemptions") }));
vi.mock("@/contexts/pos/components/terminals/terminals-page-view", () => ({ TerminalsPageView: probe("terminals") }));
vi.mock("@/contexts/pos/components/api-keys/merchant-api-keys-page-view", () => ({ MerchantApiKeysPageView: probe("api-keys") }));
vi.mock("@/contexts/tenancy/components/tenant/tenant-dashboard-page-view", () => ({ TenantDashboardPageView: probe("dashboard") }));
vi.mock("@/contexts/rewards/components/merchant-reward-detail-page-view", () => ({ MerchantRewardDetailPageView: probe("reward") }));
vi.mock("@/contexts/rewards/components/merchant-edit-reward-page-view", () => ({ MerchantEditRewardPageView: probe("edit-reward") }));
vi.mock("@/contexts/rewards/components/merchant-create-reward-page-view", () => ({ MerchantCreateRewardPageView: probe("new-reward") }));
vi.mock("@/contexts/rewards/components/merchant-rewards-page-view", () => ({ MerchantRewardsPageView: probe("rewards") }));

const TENANT = "acme-coffee";
const REWARD_ID = "0199a1b2-0000-7000-8000-0000000000a9";
const PARAMS = Promise.resolve({ tenantSlug: TENANT });
const NO_QUERY = Promise.resolve({});
const ANSWER = testEnvelope({ ok: true });

/** The props the view called `name` was last rendered with. */
function propsOf(name: string): object | undefined {
	return views.mock.calls.filter(([called]) => called === name).at(-1)?.[LIST_SLOT_INDEX.second];
}

beforeEach((): void => {
	guardTenantPage.mockResolvedValue(null);
	flagOn.mockResolvedValue(true);
	scope.mockResolvedValue({ selectedLocationId: STORE_A_LOCATION.id, effectiveLocationId: STORE_A_LOCATION.id, tenantContext: testEnvelope(TWO_STORE_CONTEXT) });
	for (const query of Object.values(queries)) {
		query.mockResolvedValue(ANSWER);
	}
	vi.spyOn(console, "error").mockImplementation((): void => {
		// unexpected failures are logged; asserted where relevant
	});
});

afterEach((): void => {
	cleanup();
	vi.resetAllMocks();
	vi.restoreAllMocks();
});

describe("tenant pages: the guard comes first", () => {
	it.each([
		["analytics", (): Promise<React.JSX.Element> => MerchantAnalyticsPage({ params: PARAMS, searchParams: NO_QUERY })],
		["redemptions", (): Promise<React.JSX.Element> => MerchantRedemptionsPage({ params: PARAMS, searchParams: NO_QUERY })],
		["terminals", (): Promise<React.JSX.Element> => MerchantTerminalsPage({ params: PARAMS })],
		["api keys", (): Promise<React.JSX.Element> => MerchantApiKeysPage({ params: PARAMS, searchParams: NO_QUERY })],
		["dashboard", (): Promise<React.JSX.Element> => TenantDashboardPage({ params: PARAMS })],
		["reward", (): Promise<React.JSX.Element> => MerchantRewardDetailPage({ params: Promise.resolve({ tenantSlug: TENANT, rewardId: REWARD_ID }) })],
		["edit reward", (): Promise<React.JSX.Element> => MerchantEditRewardPage({ params: Promise.resolve({ tenantSlug: TENANT, rewardId: REWARD_ID }) })],
		["new reward", (): Promise<React.JSX.Element> => MerchantCreateRewardPage({ params: PARAMS })],
		["rewards", (): Promise<React.JSX.Element> => MerchantRewardsPage({ params: PARAMS })],
	])("the %s page shows the guard's answer and asks the API nothing when the member may not open it", async (_name, page) => {
		guardTenantPage.mockResolvedValue(<p>no access</p>);

		render(await page());

		expect(screen.getByText("no access")).toBeTruthy();
		expect(views).not.toHaveBeenCalled();
		for (const query of Object.values(queries)) {
			expect(query).not.toHaveBeenCalled();
		}
	});
});

describe("analytics page", () => {
	it("prefetches the range in the store's zone, for the member's store", async () => {
		render(await MerchantAnalyticsPage({ params: PARAMS, searchParams: Promise.resolve({ range: "7d" }) }));

		expect(guardTenantPage).toHaveBeenCalledWith(TENANT, "/analytics");
		expect(queries.analytics).toHaveBeenCalledWith(expect.objectContaining({ tenantSlug: TENANT, locationId: STORE_A_LOCATION.id }));
		expect(propsOf("analytics")).toMatchObject({ tenantSlug: TENANT, timeZone: TWO_STORE_CONTEXT.tenant.timeZone, initialDashboard: { data: ANSWER } });
	});

	it("prefetches every store's figures when the member looks at all stores", async () => {
		scope.mockResolvedValue({ selectedLocationId: null, effectiveLocationId: null, tenantContext: testEnvelope(TWO_STORE_CONTEXT) });

		render(await MerchantAnalyticsPage({ params: PARAMS, searchParams: NO_QUERY }));

		expect(queries.analytics).toHaveBeenCalledWith(expect.objectContaining({ tenantSlug: TENANT, locationId: undefined }));
		expect(propsOf("analytics")).toMatchObject({ initialDashboard: { data: ANSWER } });
	});

	it("leaves the data to the client when the API answers with an access error", async () => {
		queries.analytics.mockImplementation(() => failedQuery(httpFailure(403)));
		scope.mockResolvedValue({ selectedLocationId: null, effectiveLocationId: null, tenantContext: undefined });

		render(await MerchantAnalyticsPage({ params: PARAMS, searchParams: NO_QUERY }));

		expect(propsOf("analytics")).toMatchObject({ initialDashboard: undefined });
	});

	it("does not exist while the analytics flag is off for the store", async () => {
		flagOn.mockResolvedValue(false);

		await expect(
			pageExit(async (): Promise<void> => {
				render(await MerchantAnalyticsPage({ params: PARAMS, searchParams: NO_QUERY }));
			}),
		).resolves.toEqual({ kind: "not-found" });
		expect(queries.analytics).not.toHaveBeenCalled();
	});
});

describe("redemptions page", () => {
	it("prefetches the requested page and today's count, both for the member's store", async () => {
		render(await MerchantRedemptionsPage({ params: PARAMS, searchParams: NO_QUERY }));

		expect(queries.redemptions).toHaveBeenCalledTimes(2);
		expect(propsOf("redemptions")).toMatchObject({
			tenantSlug: TENANT,
			initialRedemptions: { locationId: STORE_A_LOCATION.id, data: { data: ANSWER } },
			initialTodayCount: { locationId: STORE_A_LOCATION.id, data: ANSWER },
		});
	});

	it("leaves the page and the count to the client on an access answer", async () => {
		queries.redemptions.mockImplementation(() => failedQuery(httpFailure(401)));

		render(await MerchantRedemptionsPage({ params: PARAMS, searchParams: NO_QUERY }));

		expect(propsOf("redemptions")).toMatchObject({ initialRedemptions: undefined, initialTodayCount: undefined });
	});

	it("sends an outage to the error page", async () => {
		queries.redemptions.mockImplementation(() => failedQuery(httpFailure(500)));

		await expect(MerchantRedemptionsPage({ params: PARAMS, searchParams: NO_QUERY })).rejects.toThrow();
	});
});

describe("terminals page", () => {
	it("prefetches the store's terminals and the terminal settings together", async () => {
		render(await MerchantTerminalsPage({ params: PARAMS }));

		expect(queries.terminals).toHaveBeenCalledWith({ tenantSlug: TENANT, page: 1, limit: MERCHANT_TERMINALS_PAGE_SIZE, locationId: STORE_A_LOCATION.id });
		expect(propsOf("terminals")).toMatchObject({ initialTerminals: { locationId: STORE_A_LOCATION.id, data: ANSWER }, initialSettings: ANSWER });
	});

	it("hides the settings from a role that cannot read them, and leaves forbidden terminals to the client", async () => {
		queries.terminals.mockImplementation(() => failedQuery(httpFailure(403)));
		queries.terminalSettings.mockImplementation(() => failedQuery(httpFailure(403)));

		render(await MerchantTerminalsPage({ params: PARAMS }));

		expect(propsOf("terminals")).toMatchObject({ initialTerminals: undefined, initialSettings: undefined });
	});
});

describe("API keys page", () => {
	it("prefetches the chosen view and both counts for the member's store", async () => {
		render(await MerchantApiKeysPage({ params: PARAMS, searchParams: Promise.resolve({ status: "revoked" }) }));

		expect(queries.apiKeys.mock.calls.map(([input]) => input)).toEqual([
			toApiKeyListQuery(TENANT, STORE_A_LOCATION.id, "revoked"),
			toApiKeyListQuery(TENANT, STORE_A_LOCATION.id, "active"),
			toApiKeyListQuery(TENANT, STORE_A_LOCATION.id, "revoked", API_KEY_COUNT_PAGE_SIZE),
		]);
		expect(propsOf("api-keys")).toMatchObject({ initialKeys: { locationId: STORE_A_LOCATION.id, data: { active: ANSWER, revokedCount: ANSWER } } });
	});

	it("leaves every part to the client on an access answer", async () => {
		queries.apiKeys.mockImplementation(() => failedQuery(httpFailure(404)));

		render(await MerchantApiKeysPage({ params: PARAMS, searchParams: NO_QUERY }));

		expect(propsOf("api-keys")).toMatchObject({ initialKeys: { data: { list: undefined, active: undefined, revokedCount: undefined } } });
	});
});

describe("dashboard page", () => {
	it("hands the view the tenant context the layout loaded", async () => {
		loadTenantContext.mockResolvedValue(testEnvelope(TWO_STORE_CONTEXT));

		render(await TenantDashboardPage({ params: PARAMS }));

		expect(propsOf("dashboard")).toEqual({ tenantSlug: TENANT, context: TWO_STORE_CONTEXT, contextError: false });
	});

	it("says the context failed when the API refused it mid-request", async () => {
		loadTenantContext.mockResolvedValue(undefined);

		render(await TenantDashboardPage({ params: PARAMS }));

		expect(propsOf("dashboard")).toEqual({ tenantSlug: TENANT, context: null, contextError: true });
	});
});

describe("reward pages", () => {
	it.each([
		["detail", MerchantRewardDetailPage, "reward", "/rewards/[rewardId]"],
		["edit", MerchantEditRewardPage, "edit-reward", "/rewards/[rewardId]/edit"],
	] satisfies readonly (readonly [string, typeof MerchantRewardDetailPage, string, string])[])(
		"the %s page prefetches the reward, or leaves it to the client on an access answer",
		async (_label, page, view, route) => {
			render(await page({ params: Promise.resolve({ tenantSlug: TENANT, rewardId: REWARD_ID }) }));
			expect(guardTenantPage).toHaveBeenCalledWith(TENANT, route);
			expect(queries.reward).toHaveBeenCalledWith({ tenantSlug: TENANT, rewardId: REWARD_ID });
			expect(propsOf(view)).toEqual({ tenantSlug: TENANT, rewardId: REWARD_ID, initialReward: ANSWER });
			cleanup();

			queries.reward.mockImplementation(() => failedQuery(httpFailure(404)));
			render(await page({ params: Promise.resolve({ tenantSlug: TENANT, rewardId: REWARD_ID }) }));
			expect(propsOf(view)).toEqual({ tenantSlug: TENANT, rewardId: REWARD_ID, initialReward: undefined });
		},
	);

	it("leaves the rewards list to the client, which knows the store filter", async () => {
		render(await MerchantRewardsPage({ params: PARAMS }));

		expect(guardTenantPage).toHaveBeenCalledWith(TENANT, "/rewards");
		expect(propsOf("rewards")).toEqual({ tenantSlug: TENANT });
	});

	it("opens a new reward as a café offer by default", async () => {
		render(await MerchantCreateRewardPage({ params: PARAMS }));

		expect(propsOf("new-reward")).toEqual({ tenantSlug: TENANT, defaultCategory: "cafe" });
	});
});
