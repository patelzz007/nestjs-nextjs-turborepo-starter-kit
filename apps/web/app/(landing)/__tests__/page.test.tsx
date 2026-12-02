// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { ApiPaginatedMetaSchema, epochMs, type Envelope, type RewardResponse, type TierAvailability } from "@workspace/shared";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { LandingCallToActionProps } from "@/components/landing/landing-call-to-action";
import type { LandingHeroProps } from "@/components/landing/landing-hero";
import type { LandingMerchantsProps } from "@/components/landing/landing-merchants";
import type { DashboardBrowseViewProps } from "@/contexts/rewards/components/browse/view";
import { REWARDS_BROWSE_URL_STATE, toRewardsBrowseListQuery } from "@/contexts/rewards/url-state/rewards-browse";
import { loginPath, ROUTE_PREFIXES, ROUTES } from "@/lib/routes";
import { TEST_RESPONSE_META, testEnvelope } from "@/testing/envelope";
import { buildRewardResponse } from "@/testing/reward";

import LandingLoading from "../loading";
import LandingPage from "../page";

type ListQuery = ReturnType<typeof toRewardsBrowseListQuery>;
type RewardsPage = Envelope<RewardResponse[]>;

const { listQuery, hasServerSession, readTierAvailability, hero, merchants, browse, callToAction } = vi.hoisted(() => ({
	listQuery: vi.fn<(input: ListQuery) => Promise<RewardsPage>>(),
	hasServerSession: vi.fn<() => Promise<boolean>>(),
	readTierAvailability: vi.fn<() => Promise<TierAvailability | undefined>>(),
	hero: vi.fn<(props: LandingHeroProps) => void>(),
	merchants: vi.fn<(props: LandingMerchantsProps) => void>(),
	browse: vi.fn<(props: DashboardBrowseViewProps) => void>(),
	callToAction: vi.fn<(props: LandingCallToActionProps) => void>(),
}));

vi.mock("@/lib/web-server-api", () => ({ createWebServerCaller: (): object => ({ rewards: { list: { query: listQuery } } }) }));
vi.mock("@/contexts/identity/lib/server", () => ({ hasServerSession }));
vi.mock("@/contexts/tiers/lib/server-tier-availability", () => ({ readTierAvailability }));
// The landing's sections are probes: this suite checks what the server hands each of them.
vi.mock("@/components/landing/landing-shell", () => ({ LandingShell: ({ children }: { readonly children: React.ReactNode }): React.JSX.Element => <main>{children}</main> }));
vi.mock("@/components/landing/landing-how-it-works", () => ({ LandingHowItWorks: (): React.JSX.Element => <p>how it works</p> }));
vi.mock("@/components/loading/landing-page-skeleton", () => ({ LandingPageSkeleton: (): React.JSX.Element => <p>landing skeleton</p> }));
vi.mock("@/components/landing/landing-hero", () => ({
	LandingHero: (props: LandingHeroProps): React.JSX.Element => {
		hero(props);
		return <p>hero</p>;
	},
}));
vi.mock("@/components/landing/landing-merchants", () => ({
	LandingMerchants: (props: LandingMerchantsProps): React.JSX.Element => {
		merchants(props);
		return <p>merchants</p>;
	},
}));
vi.mock("@/contexts/rewards/components/browse/view", () => ({
	DashboardBrowseView: (props: DashboardBrowseViewProps): React.JSX.Element => {
		browse(props);
		return <p>catalog</p>;
	},
}));
vi.mock("@/components/landing/landing-call-to-action", () => ({
	LandingCallToAction: (props: LandingCallToActionProps): React.JSX.Element => {
		callToAction(props);
		return <p>call to action</p>;
	},
}));

const FAR_FUTURE = epochMs(4_102_444_800_000);
const LATER = epochMs(4_102_444_900_000);
const PAST = epochMs(1);
const LIVE_TOTAL = 42;

const ENDING_LATER = buildRewardResponse({
	id: "00000000-0000-4000-8000-000000000011",
	title: "Later",
	tenantName: "Brew & Bean KL",
	expiryDate: LATER,
	quantityRemaining: 5,
});
const ENDING_SOON = buildRewardResponse({
	id: "00000000-0000-4000-8000-000000000012",
	title: "Soon",
	tenantName: "Noodle House",
	expiryDate: FAR_FUTURE,
	quantityRemaining: 2,
});
const EXPIRED = buildRewardResponse({ id: "00000000-0000-4000-8000-000000000013", title: "Expired", tenantName: "Old Shop", expiryDate: PAST, quantityRemaining: 9 });
const SOLD_OUT = buildRewardResponse({ id: "00000000-0000-4000-8000-000000000014", title: "Sold out", tenantName: "Brew & Bean KL", expiryDate: LATER, quantityRemaining: 0 });

function rewardsPage(rewards: readonly RewardResponse[], total: number): RewardsPage {
	return testEnvelope(
		[...rewards],
		ApiPaginatedMetaSchema.parse({ ...TEST_RESPONSE_META, limit: 20, total, page: 1, totalPages: 3, nextCursor: null, hasNext: true, hasPrevious: false }),
	);
}

const DEFAULT_PAGE = rewardsPage([ENDING_LATER, EXPIRED, ENDING_SOON, SOLD_OUT], LIVE_TOTAL);
const FILTERED_PAGE = rewardsPage([ENDING_SOON], 1);
const TIERS_ON: TierAvailability = { enabled: true, viewerTier: "SILVER" };

async function renderPage(query: Record<string, string> = {}): Promise<void> {
	render(await LandingPage({ searchParams: Promise.resolve(query) }));
}

/** The props a probe was last rendered with. */
function lastProps<Props>(probe: { readonly mock: { readonly lastCall: [Props] | undefined } }): Props {
	const [props] = probe.mock.lastCall ?? [];
	if (props === undefined) {
		throw new Error("the section was not rendered");
	}
	return props;
}

beforeEach((): void => {
	hasServerSession.mockResolvedValue(false);
	readTierAvailability.mockResolvedValue({ enabled: false });
	listQuery.mockResolvedValue(DEFAULT_PAGE);
});

afterEach((): void => {
	cleanup();
	vi.resetAllMocks();
});

describe("LandingPage (server): a guest on the plain landing", () => {
	it("asks for the first catalog page once and feeds the hero, the merchant strip and the catalog from it", async () => {
		await renderPage();

		expect(listQuery).toHaveBeenCalledTimes(1);
		expect(listQuery).toHaveBeenCalledWith(toRewardsBrowseListQuery(REWARDS_BROWSE_URL_STATE.defaults, false));
		const heroProps = lastProps(hero);
		// Only offers still claimable, soonest-ending first.
		expect(heroProps.featuredOffers.map((offer) => offer.title)).toEqual(["Soon", "Later"]);
		expect(heroProps.liveOfferCount).toBe(LIVE_TOTAL);
		expect(lastProps(merchants).merchantNames).toEqual(["Brew & Bean KL", "Old Shop", "Noodle House"]);
		expect(lastProps(browse)).toMatchObject({
			variant: "landing",
			detailPathPrefix: ROUTE_PREFIXES.publicRewards,
			initialPage: { stateKey: REWARDS_BROWSE_URL_STATE.serialize(REWARDS_BROWSE_URL_STATE.defaults), data: DEFAULT_PAGE },
			tierAvailability: { enabled: false },
		});
		expect(screen.getByText("how it works")).toBeTruthy();
	});

	it("points a guest to sign in, and back to browsing afterwards", async () => {
		await renderPage();

		expect(lastProps(hero).secondaryAction).toEqual({ label: "Sign in to claim", href: loginPath(ROUTES.dashboard.browse) });
		expect(lastProps(callToAction)).toEqual({
			heading: "Ready to claim your first reward?",
			description: "A free account takes a minute. Claim an offer, then show the QR code in store.",
			action: { label: "Sign in or create account", href: loginPath(ROUTES.dashboard.browse) },
		});
	});
});

describe("LandingPage (server): a member on a filtered landing", () => {
	it("fetches the whole catalog for the hero and the filtered page for the catalog, both with locked rewards while tiers are on", async () => {
		hasServerSession.mockResolvedValue(true);
		readTierAvailability.mockResolvedValue(TIERS_ON);
		listQuery.mockImplementation((input: ListQuery): Promise<RewardsPage> => Promise.resolve(input.search === undefined ? DEFAULT_PAGE : FILTERED_PAGE));
		const query = { search: "noodle" };
		const filtered = REWARDS_BROWSE_URL_STATE.parse(query);

		await renderPage(query);

		expect(listQuery.mock.calls).toEqual([[toRewardsBrowseListQuery(REWARDS_BROWSE_URL_STATE.defaults, true)], [toRewardsBrowseListQuery(filtered, true)]]);
		expect(lastProps(hero).liveOfferCount).toBe(LIVE_TOTAL);
		expect(lastProps(browse)).toMatchObject({ initialPage: { stateKey: REWARDS_BROWSE_URL_STATE.serialize(filtered), data: FILTERED_PAGE }, tierAvailability: TIERS_ON });
	});

	it("sends a member to the app and their wallet instead of sign-in", async () => {
		hasServerSession.mockResolvedValue(true);

		await renderPage();

		expect(lastProps(hero).secondaryAction).toEqual({ label: "Go to dashboard", href: ROUTES.dashboard.browse });
		expect(lastProps(callToAction)).toEqual({
			heading: "Your rewards are waiting",
			description: "Check what's in your wallet, what expires soon, and redeem at the counter.",
			action: { label: "Open my wallet", href: ROUTES.dashboard.wallet },
		});
	});
});

describe("LandingPage (server): when the catalog cannot be read", () => {
	it("still renders, with nothing featured, no count and no prefetched page for the catalog to fetch itself", async () => {
		listQuery.mockRejectedValue(new Error("api down"));

		await renderPage();

		expect(lastProps(hero)).toMatchObject({ featuredOffers: [], liveOfferCount: undefined });
		expect(lastProps(merchants).merchantNames).toEqual([]);
		expect(lastProps(browse).initialPage).toBeUndefined();
	});

	it("keeps the hero when only the filtered page failed", async () => {
		listQuery.mockImplementation((input: ListQuery): Promise<RewardsPage> =>
			input.search === undefined ? Promise.resolve(DEFAULT_PAGE) : Promise.reject(new Error("timeout")),
		);

		await renderPage({ search: "noodle" });

		expect(lastProps(hero).liveOfferCount).toBe(LIVE_TOTAL);
		expect(lastProps(browse).initialPage).toBeUndefined();
	});

	it("shows no live count when the answer carries no page totals", async () => {
		listQuery.mockResolvedValue(testEnvelope([ENDING_SOON], TEST_RESPONSE_META));

		await renderPage();

		expect(lastProps(hero).liveOfferCount).toBeUndefined();
		expect(lastProps(hero).featuredOffers.map((offer) => offer.title)).toEqual(["Soon"]);
	});
});

describe("LandingLoading", () => {
	it("shows the landing skeleton inside the landing frame", () => {
		render(<LandingLoading />);

		expect(screen.getByRole("main").textContent).toBe("landing skeleton");
	});
});
