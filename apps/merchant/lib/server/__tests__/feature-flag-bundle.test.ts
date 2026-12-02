import { epochMs, FeatureFlagBundleSchema, type FeatureFlagBundle } from "@workspace/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { isMerchantFeatureEnabled, loadMerchantFeatureFlagBundle } from "@/lib/server/feature-flag-bundle";
import { testEnvelope } from "@/testing/envelope";
import { STORE_A_LOCATION, TEST_TENANT_ID, TWO_STORE_CONTEXT } from "@/testing/tenant-context";

const { scope, bundleQuery } = vi.hoisted(() => ({
	scope: vi.fn<(tenantSlug: string) => Promise<object>>(),
	bundleQuery: vi.fn<(input: object) => Promise<object>>(),
}));

vi.mock("@/contexts/tenancy/lib/tenant/server-location-scope", () => ({ loadServerLocationScope: scope }));
vi.mock("@/contexts/tenancy/lib/tenant/tenant-server-caller", () => ({
	loadTenantServerCaller: (): Promise<object> => Promise.resolve({ featureFlags: { bundle: { query: bundleQuery } } }),
}));

/** A bundle where the API turned `merchant-analytics` off for this store. */
const ANALYTICS_OFF: FeatureFlagBundle = FeatureFlagBundleSchema.parse({
	version: 1,
	app: "merchant",
	evaluatedAt: epochMs(1_800_000_000_000),
	nextChangeAt: null,
	flags: [{ key: "merchant-analytics", on: false, source: "OVERRIDE_TENANT", revision: null, ruleId: null }],
	configs: [],
});

beforeEach((): void => {
	scope.mockResolvedValue({ selectedLocationId: STORE_A_LOCATION.id, effectiveLocationId: STORE_A_LOCATION.id, tenantContext: testEnvelope(TWO_STORE_CONTEXT) });
	bundleQuery.mockResolvedValue(testEnvelope(ANALYTICS_OFF));
	vi.spyOn(console, "error").mockImplementation((): void => {
		// asserted where relevant
	});
});

afterEach((): void => {
	vi.resetAllMocks();
	vi.restoreAllMocks();
});

describe("loadMerchantFeatureFlagBundle", () => {
	it("asks for the merchant console's bundle for this tenant and the store in effect", async () => {
		await expect(loadMerchantFeatureFlagBundle("acme-coffee")).resolves.toEqual(ANALYTICS_OFF);
		expect(bundleQuery).toHaveBeenCalledWith({ app: "merchant", tenantId: TEST_TENANT_ID, locationId: STORE_A_LOCATION.id });
	});

	it("asks nothing for a member who is not one of the tenant's", async () => {
		scope.mockResolvedValue({ selectedLocationId: null, effectiveLocationId: null, tenantContext: undefined });

		await expect(loadMerchantFeatureFlagBundle("other-shop")).resolves.toBeNull();
		expect(bundleQuery).not.toHaveBeenCalled();
	});

	it("answers null and logs when the API cannot answer, so every flag reads as its default", async () => {
		const failure = new Error("api down");
		bundleQuery.mockRejectedValue(failure);

		await expect(loadMerchantFeatureFlagBundle("acme-coffee")).resolves.toBeNull();
		expect(console.error).toHaveBeenCalledWith("[merchant] feature flag bundle could not be loaded; every flag reads as its default", failure);
	});
});

describe("isMerchantFeatureEnabled", () => {
	it("reads the API's value, and the flag's default when there is none", async () => {
		await expect(isMerchantFeatureEnabled("acme-coffee", "merchant-analytics")).resolves.toBe(false);

		bundleQuery.mockRejectedValue(new Error("timeout"));
		await expect(isMerchantFeatureEnabled("acme-coffee", "customer-tiers")).resolves.toBe(true);
	});
});
