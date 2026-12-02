import { epochMs, FeatureFlagBundleSchema, type Envelope, type FeatureFlagBundle, type FeatureFlagBundleQuery } from "@workspace/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { isWebFeatureEnabled, loadWebFeatureFlagBundle } from "@/lib/server/feature-flag-bundle";
import { TEST_RESPONSE_META, testEnvelope } from "@/testing/envelope";

const { bundleQuery, readRequestLanguage } = vi.hoisted(() => ({
	bundleQuery: vi.fn<(input: FeatureFlagBundleQuery) => Promise<Envelope<FeatureFlagBundle>>>(),
	readRequestLanguage: vi.fn<() => Promise<"en" | "ms">>(),
}));

vi.mock("@/lib/web-server-api", () => ({ createWebServerCaller: (): object => ({ featureFlags: { bundle: { query: bundleQuery } } }) }));
vi.mock("@workspace/client/lib/i18n/request-language", () => ({ readRequestLanguage }));

/** A bundle where the API turned `customer-tiers` (on by default) off. */
const TIERS_OFF: FeatureFlagBundle = FeatureFlagBundleSchema.parse({
	version: 3,
	app: "web",
	evaluatedAt: epochMs(1_800_000_000_000),
	nextChangeAt: null,
	flags: [{ key: "customer-tiers", on: false, source: "KILL_SWITCH", revision: null, ruleId: null }],
	configs: [],
});

beforeEach((): void => {
	readRequestLanguage.mockResolvedValue("ms");
	vi.spyOn(console, "error").mockImplementation((): void => {
		// asserted where relevant
	});
});

afterEach((): void => {
	vi.resetAllMocks();
	vi.restoreAllMocks();
});

describe("loadWebFeatureFlagBundle", () => {
	it("asks the API for the web app's bundle in the request's language", async () => {
		bundleQuery.mockResolvedValue(testEnvelope(TIERS_OFF, TEST_RESPONSE_META));

		await expect(loadWebFeatureFlagBundle()).resolves.toEqual(TIERS_OFF);
		expect(bundleQuery).toHaveBeenCalledWith({ app: "web", locale: "ms" });
	});

	it("answers null and logs when the API cannot answer, so every flag reads as its default", async () => {
		const failure = new Error("api down");
		bundleQuery.mockRejectedValue(failure);

		await expect(loadWebFeatureFlagBundle()).resolves.toBeNull();
		expect(console.error).toHaveBeenCalledWith("[web] feature flag bundle could not be loaded; every flag reads as its default", failure);
	});
});

describe("isWebFeatureEnabled", () => {
	it("reads the API's value for the flag", async () => {
		bundleQuery.mockResolvedValue(testEnvelope(TIERS_OFF, TEST_RESPONSE_META));

		await expect(isWebFeatureEnabled("customer-tiers")).resolves.toBe(false);
	});

	it("falls back to the flag's own default when the bundle could not be read", async () => {
		bundleQuery.mockRejectedValue(new Error("timeout"));

		await expect(isWebFeatureEnabled("customer-tiers")).resolves.toBe(true);
	});
});
