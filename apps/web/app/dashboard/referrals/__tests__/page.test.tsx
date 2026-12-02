// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import type * as ServerApi from "@workspace/client/lib/api/server-api";
import {
	ApiPaginatedMetaSchema,
	epochMs,
	type Envelope,
	type SignupReferralDashboard,
	type SignupReferralRefereeItem,
	type SignupReferralRefereeListQuery,
} from "@workspace/shared";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { SignupReferralPageViewProps } from "@/contexts/referrals/components/signup-referral-page-view";
import { SIGNUP_REFERRALS_DASHBOARD_PREFETCH_KEY, SIGNUP_REFERRALS_REFEREES_URL_STATE, toSignupReferralRefereesQuery } from "@/contexts/referrals/url-state/signup-referrals";
import { loginPath, ROUTES } from "@/lib/routes";
import { TEST_RESPONSE_META, testEnvelope } from "@/testing/envelope";
import { pageExit } from "@/testing/navigation";
import { failedQuery, httpFailure } from "@/testing/server-query";

import DashboardReferralsLoading from "../loading";
import DashboardReferralsPage from "../page";

type RefereesPage = Envelope<SignupReferralRefereeItem[]>;

const { dashboardQuery, refereesQuery, guardWebPage, referralView, gatedFeature } = vi.hoisted(() => ({
	dashboardQuery: vi.fn<(input: undefined) => Promise<Envelope<SignupReferralDashboard>>>(),
	refereesQuery: vi.fn<(input: SignupReferralRefereeListQuery) => Promise<RefereesPage>>(),
	guardWebPage: vi.fn<(returnPath: string) => Promise<void>>(),
	referralView: vi.fn<(props: SignupReferralPageViewProps) => React.JSX.Element>(),
	gatedFeature: vi.fn<(feature: string) => void>(),
}));

vi.mock("@/lib/web-server-api", () => ({
	createWebServerCaller: (): object => ({ auth: { signupReferralsDashboard: { query: dashboardQuery }, signupReferralsReferees: { query: refereesQuery } } }),
}));
vi.mock("@/contexts/identity/lib/page-guard", () => ({ guardWebPage }));
// The client view, the client-side gate and the skeleton are probes: this suite checks what the server hands them.
vi.mock("@/contexts/referrals/components/signup-referral-page-view", () => ({ SignupReferralPageView: referralView }));
vi.mock("@/contexts/identity/components/access-gate", () => ({
	AccessGate: ({ feature, children }: { readonly feature: string; readonly children: React.ReactNode }): React.JSX.Element => {
		gatedFeature(feature);
		return <>{children}</>;
	},
}));
vi.mock("@/contexts/identity/components/access-fallback", () => ({
	FeatureUnavailableNotice: ({ feature }: { readonly feature: string }): React.JSX.Element => <p>{feature} unavailable</p>,
}));
vi.mock("@/components/loading/referrals-skeleton", () => ({ ReferralsPageSkeleton: (): React.JSX.Element => <p>referrals skeleton</p> }));
vi.mock("@workspace/client/lib/api/server-api", async (importOriginal) => {
	const { withTestFailureClassifier } = await import("@/testing/server-query");
	return withTestFailureClassifier(await importOriginal<typeof ServerApi>());
});
vi.mock("next/navigation", async (importOriginal) => {
	const { withNavigationSignals } = await import("@/testing/navigation");
	return withNavigationSignals(await importOriginal<typeof import("next/navigation")>());
});

const DASHBOARD: Envelope<SignupReferralDashboard> = testEnvelope(
	{ code: "AB23CD45", expiresAt: epochMs(1_800_000_000_000), shareable: true, codeState: "active" },
	TEST_RESPONSE_META,
);
const REFEREES: RefereesPage = testEnvelope(
	[],
	ApiPaginatedMetaSchema.parse({ ...TEST_RESPONSE_META, limit: 10, total: 0, page: 1, totalPages: 1, nextCursor: null, hasNext: false, hasPrevious: false }),
);

async function renderPage(query: Record<string, string> = {}): Promise<void> {
	render(await DashboardReferralsPage({ searchParams: Promise.resolve(query) }));
}

beforeEach((): void => {
	guardWebPage.mockResolvedValue(undefined);
	dashboardQuery.mockResolvedValue(DASHBOARD);
	refereesQuery.mockResolvedValue(REFEREES);
	referralView.mockReturnValue(<p>referrals view</p>);
	vi.spyOn(console, "error").mockImplementation((): void => {
		// unexpected failures are logged; asserted where relevant
	});
});

afterEach((): void => {
	cleanup();
	vi.resetAllMocks();
	vi.restoreAllMocks();
});

describe("DashboardReferralsPage (server)", () => {
	it("guards the page, then hands the code dashboard and the referees page to the gated view", async () => {
		const query = { page: "2" };
		const urlState = SIGNUP_REFERRALS_REFEREES_URL_STATE.parse(query);

		await renderPage(query);

		expect(guardWebPage).toHaveBeenCalledWith(ROUTES.dashboard.referrals);
		expect(refereesQuery).toHaveBeenCalledWith(toSignupReferralRefereesQuery(urlState));
		expect(gatedFeature).toHaveBeenCalledWith("referrals");
		const [props] = referralView.mock.lastCall ?? [];
		expect(props).toEqual({
			initialDashboard: { stateKey: SIGNUP_REFERRALS_DASHBOARD_PREFETCH_KEY, data: DASHBOARD },
			initialReferees: { stateKey: SIGNUP_REFERRALS_REFEREES_URL_STATE.serialize(urlState), data: REFEREES },
		});
		expect(screen.getByText("referrals view")).toBeTruthy();
	});

	it.each([
		["the code dashboard", (): void => void dashboardQuery.mockImplementation(() => failedQuery(httpFailure(401)))],
		["the referees list", (): void => void refereesQuery.mockImplementation(() => failedQuery(httpFailure(401)))],
	])("sends a visitor whose session %s rejects to sign-in, and back here afterwards", async (_source, reject) => {
		reject();

		await expect(pageExit(renderPage)).resolves.toEqual({ kind: "redirect", url: loginPath(ROUTES.dashboard.referrals) });
		expect(referralView).not.toHaveBeenCalled();
	});

	it.each([
		["the code dashboard", (): void => void dashboardQuery.mockImplementation(() => failedQuery(httpFailure(403)))],
		["the referees list", (): void => void refereesQuery.mockImplementation(() => failedQuery(httpFailure(403)))],
	])("says referrals are unavailable when %s is forbidden", async (_source, forbid) => {
		forbid();

		await renderPage();

		expect(screen.getByText("referrals unavailable")).toBeTruthy();
		expect(referralView).not.toHaveBeenCalled();
	});

	it("lets any other failure reach the error page", async () => {
		dashboardQuery.mockImplementation(() => failedQuery(httpFailure(500)));

		await expect(renderPage()).rejects.toThrow("auth.signupReferralsDashboard failed during server render");
		expect(referralView).not.toHaveBeenCalled();
	});
});

describe("DashboardReferralsLoading", () => {
	it("shows the referrals skeleton while the server fetches", () => {
		render(<DashboardReferralsLoading />);

		expect(screen.getByText("referrals skeleton")).toBeTruthy();
	});
});
