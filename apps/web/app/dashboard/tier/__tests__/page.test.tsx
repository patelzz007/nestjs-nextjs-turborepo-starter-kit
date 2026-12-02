// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import type * as ServerApi from "@workspace/client/lib/api/server-api";
import { DEFAULT_TIER_RULES, LIST_SLOT_INDEX, MyTierSchema, type Envelope, type MyTier } from "@workspace/shared";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { loginPath, ROUTES } from "@/lib/routes";
import { TEST_RESPONSE_META, testEnvelope } from "@/testing/envelope";
import { pageExit } from "@/testing/navigation";
import { failedQuery, httpFailure } from "@/testing/server-query";

import DashboardTierLoading from "../loading";
import DashboardTierPage from "../page";

const { tierQuery, guardWebPage, tierView } = vi.hoisted(() => ({
	tierQuery: vi.fn<(input: undefined) => Promise<Envelope<MyTier>>>(),
	guardWebPage: vi.fn<(returnPath: string) => Promise<void>>(),
	tierView: vi.fn<(props: { readonly page: MyTier }) => React.JSX.Element>(),
}));

vi.mock("@/lib/web-server-api", () => ({ createWebServerCaller: (): object => ({ tiers: { me: { query: tierQuery } } }) }));
vi.mock("@/contexts/identity/lib/page-guard", () => ({ guardWebPage }));
// The client view and the skeleton are probes: this suite checks what the server hands them.
vi.mock("@/contexts/tiers/components/tier-page-view", () => ({ TierPageView: tierView }));
vi.mock("@/components/loading/tier-skeleton", () => ({ TierPageSkeleton: (): React.JSX.Element => <p>tier skeleton</p> }));
vi.mock("@workspace/client/lib/api/server-api", async (importOriginal) => {
	const { withTestFailureClassifier } = await import("@/testing/server-query");
	return withTestFailureClassifier(await importOriginal<typeof ServerApi>());
});
vi.mock("next/navigation", async (importOriginal) => {
	const { withNavigationSignals } = await import("@/testing/navigation");
	return withNavigationSignals(await importOriginal<typeof import("next/navigation")>());
});

const MY_TIER: MyTier = MyTierSchema.parse({
	tier: "SILVER",
	countedRedemptions: 16,
	nextTier: "GOLD",
	redemptionsToNextTier: 9,
	holdUntil: null,
	demotionWarning: null,
	merchants: [],
	upcomingDropOffs: [],
	history: [],
	rules: DEFAULT_TIER_RULES,
});

async function renderPage(): Promise<void> {
	render(await DashboardTierPage());
}

beforeEach((): void => {
	guardWebPage.mockResolvedValue(undefined);
	tierView.mockReturnValue(<p>tier view</p>);
	vi.spyOn(console, "error").mockImplementation((): void => {
		// unexpected failures are logged; asserted where relevant
	});
});

afterEach((): void => {
	cleanup();
	vi.resetAllMocks();
	vi.restoreAllMocks();
});

describe("DashboardTierPage (server)", () => {
	it("guards the page, then hands the customer's tier to the view", async () => {
		tierQuery.mockResolvedValue(testEnvelope(MY_TIER, TEST_RESPONSE_META));

		await renderPage();

		expect(guardWebPage).toHaveBeenCalledWith(ROUTES.dashboard.tier);
		expect(tierView.mock.lastCall?.[LIST_SLOT_INDEX.first]).toEqual({ page: MY_TIER });
		expect(screen.getByText("tier view")).toBeTruthy();
	});

	it("sends a visitor without a usable session to sign-in, and back here afterwards", async () => {
		tierQuery.mockImplementation(() => failedQuery(httpFailure(401)));

		await expect(pageExit(renderPage)).resolves.toEqual({ kind: "redirect", url: loginPath(ROUTES.dashboard.tier) });
	});

	it("answers not found while tiers are off (the API's 404)", async () => {
		tierQuery.mockImplementation(() => failedQuery(httpFailure(404)));

		await expect(pageExit(renderPage)).resolves.toEqual({ kind: "not-found" });
		expect(tierView).not.toHaveBeenCalled();
	});

	it("lets any other failure reach the error page", async () => {
		tierQuery.mockImplementation(() => failedQuery(httpFailure(500)));

		await expect(renderPage()).rejects.toThrow("tiers.me failed during server render");
	});
});

describe("DashboardTierLoading", () => {
	it("shows the tier skeleton while the server reads the tier", () => {
		render(<DashboardTierLoading />);

		expect(screen.getByText("tier skeleton")).toBeTruthy();
	});
});
