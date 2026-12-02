// Which feature flags are on for the request's staff member: the API's evaluated bundle (none when the API could
// not answer, so every flag reads as its code default), and the merchant-invites flag only where the deployment
// offers inviting. A failure the staff member could not cause is logged; an expected refusal (403) is not. The real
// server caller runs against a stubbed `fetch`, so an actual HTTP answer (or outage) is what each case sees.
import { epochMs, FeatureFlagBundleSchema, featureFlagKeysFor, type FeatureFlagBundle } from "@workspace/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { isFeatureEnabled, loadEnabledFeatureFlags, loadFeatureFlagBundle } from "@/lib/server/feature-flag-settings";
import { loadMerchantInvitingOffered } from "@/lib/server/merchant-invite-availability";

vi.mock("server-only", () => ({}));
vi.mock("@workspace/client/lib/api/config", () => ({ API_BASE_URL: "http://api.test", API_URL_PREFIX: "/api/v1", RUNTIME_NODE_ENV: "test" }));
vi.mock("next/headers", () => ({
	cookies: (): Promise<object> =>
		Promise.resolve({ get: (name: string): { readonly value: string } | undefined => (name.startsWith("admin") ? { value: "token" } : undefined) }),
	headers: (): Promise<Headers> => Promise.resolve(new Headers()),
}));

const NOW = epochMs(1_790_812_800_000);

/** One API answer: a body it returned, or the HTTP status it failed with. */
type Answer = { readonly body: object } | { readonly status: number };

/** What the API answers each kind of request with in the current test. */
interface Answers {
	bundle: Answer;
	availability: Answer;
}

let answers: Answers;

/** A bundle with every admin flag on. */
function bundleWithEverythingOn(): FeatureFlagBundle {
	return FeatureFlagBundleSchema.parse({
		version: 3,
		app: "admin",
		evaluatedAt: NOW,
		nextChangeAt: null,
		flags: featureFlagKeysFor("admin").map((key) => ({ key, on: true, source: "RULE", revision: 1, ruleId: null })),
		configs: [],
	});
}

function respond(answer: Answer): Response {
	if ("status" in answer) {
		const body = { success: false, error: { code: "X", message: "x" }, meta: { correlationId: "c-1", timestamp: NOW } };
		return new Response(JSON.stringify(body), { status: answer.status, headers: { "content-type": "application/json" } });
	}
	return new Response(JSON.stringify({ success: true, data: answer.body, meta: { correlationId: "c-1", timestamp: NOW } }), {
		status: 200,
		headers: { "content-type": "application/json" },
	});
}

/** The API, as the server caller reaches it (by URL): the invite question, or the flag bundle. */
function fakeFetch(url: string): Promise<Response> {
	return Promise.resolve(respond(url.includes("invite") ? answers.availability : answers.bundle));
}

beforeEach((): void => {
	answers = { bundle: { body: bundleWithEverythingOn() }, availability: { body: { available: true } } };
	vi.stubGlobal("fetch", fakeFetch);
	vi.spyOn(console, "error").mockImplementation((): void => undefined);
	vi.spyOn(console, "warn").mockImplementation((): void => undefined);
});

afterEach((): void => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe("loadFeatureFlagBundle", () => {
	it("is the API's evaluated bundle", async () => {
		await expect(loadFeatureFlagBundle()).resolves.toEqual(bundleWithEverythingOn());
	});

	it("is none when the API failed, logging only a failure the staff member could not cause", async () => {
		answers.bundle = { status: 500 };
		await expect(loadFeatureFlagBundle()).resolves.toBeNull();
		expect(console.error).toHaveBeenCalled();
		vi.mocked(console.error).mockClear();

		answers.bundle = { status: 403 };
		await expect(loadFeatureFlagBundle()).resolves.toBeNull();
		expect(console.error).not.toHaveBeenCalled();
	});
});

describe("loadEnabledFeatureFlags and isFeatureEnabled", () => {
	it("turns on what the bundle turns on, merchant invites only where inviting is offered", async () => {
		answers.availability = { body: { available: false } };

		const enabled = await loadEnabledFeatureFlags();

		expect(enabled).toContain("showcase");
		expect(enabled).not.toContain("merchant-invites");
		await expect(isFeatureEnabled("showcase")).resolves.toBe(true);
		await expect(isFeatureEnabled("merchant-invites")).resolves.toBe(false);
	});
});

describe("loadMerchantInvitingOffered", () => {
	it("follows the API's answer, and keeps inviting offered when the API did not answer", async () => {
		answers.availability = { body: { available: false } };
		await expect(loadMerchantInvitingOffered()).resolves.toBe(false);

		answers.availability = { status: 500 };
		await expect(loadMerchantInvitingOffered()).resolves.toBe(true);
		expect(console.error).toHaveBeenCalled();
		vi.mocked(console.error).mockClear();

		answers.availability = { status: 403 };
		await expect(loadMerchantInvitingOffered()).resolves.toBe(true);
		expect(console.error).not.toHaveBeenCalled();
	});
});
