// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import type { RewardResponse, TierAvailability } from "@workspace/shared";
import { ClientTestProviders } from "@workspace/client/testing/client-test-providers";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { RewardClaimFlowProps } from "@/contexts/rewards/components/detail/claim-flow";
import { RewardDetailView } from "@/contexts/rewards/components/detail/view";
import { ROUTES } from "@/lib/routes";
import { buildRewardResponse, type RewardFixtureOverrides } from "@/testing/reward";

const REWARD_ID = "00000000-0000-4000-8000-000000000001";
const MINUTE_MS = 60_000;
const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
/** A fixed clock, so "days left" never depends on when the suite runs. */
const NOW_MS = 1_800_000_000_000;

interface RewardQueryStub {
	readonly data: { readonly data: RewardResponse } | undefined;
	readonly isLoading: boolean;
	readonly refetch: () => Promise<void>;
}

const { rewardQuery, refetch, claimFlow, lockedPanel, share } = vi.hoisted(() => ({
	rewardQuery: vi.fn<() => RewardQueryStub>(),
	refetch: vi.fn<() => Promise<void>>(),
	claimFlow: vi.fn<(props: RewardClaimFlowProps) => void>(),
	lockedPanel: vi.fn<(props: object) => void>(),
	share: vi.fn<(props: { readonly rewardId: string }) => void>(),
}));

vi.mock("@workspace/client/lib/contexts/identity", () => ({ useAuth: (): object => ({ api: { rewards: { detail: { useQuery: rewardQuery } } } }) }));
vi.mock("next/navigation", () => ({ usePathname: (): string => `/rewards/${REWARD_ID}`, useSearchParams: (): URLSearchParams => new URLSearchParams() }));
// The claim flow, the gate, the tier panel and the side sections have their own suites: here they are probes, so the
// view's own reactions to them (refetches, the held unit) can be driven directly.
vi.mock("@/contexts/rewards/components/detail/claim-flow", () => ({
	RewardClaimFlow: (props: RewardClaimFlowProps): React.JSX.Element => {
		claimFlow(props);
		return <p>claim flow</p>;
	},
}));
vi.mock("@/contexts/identity", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/contexts/identity")>()),
	AccessGate: ({ children }: { readonly children: React.ReactNode }): React.JSX.Element => <>{children}</>,
}));
vi.mock("@/contexts/tiers", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/contexts/tiers")>()),
	LockedRewardPanel: (props: object): React.JSX.Element => {
		lockedPanel(props);
		return <p>locked panel</p>;
	},
}));
vi.mock("@/contexts/referrals", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/contexts/referrals")>()),
	ReferralAttributionCapture: (): null => null,
	RewardReferralShare: (props: { readonly rewardId: string }): React.JSX.Element => {
		share(props);
		return <p>share link</p>;
	},
}));
vi.mock("@/contexts/rewards/components/detail/more-from-merchant", () => ({ RewardMoreFromMerchant: (): null => null }));

function reward(overrides: RewardFixtureOverrides = {}): RewardResponse {
	return buildRewardResponse({
		id: REWARD_ID,
		title: "Free coffee",
		expiryDate: NOW_MS + 10 * DAY_MS,
		quantityRemaining: 50,
		quantityTotal: 100,
		claimCount: 0,
		...overrides,
	});
}

function answer(data: RewardResponse | undefined, isLoading = false): void {
	rewardQuery.mockReturnValue({ data: data === undefined ? undefined : { data }, isLoading, refetch });
}

function renderView(tierAvailability?: TierAvailability): void {
	render(<RewardDetailView rewardId={REWARD_ID} tierAvailability={tierAvailability} />, { wrapper: ClientTestProviders });
}

/** The "N claimed" line (its number is a separate span), or `undefined` when the page shows none. */
function claimCountLine(): string | undefined {
	return [...document.querySelectorAll("span")].map((span) => span.textContent).find((text) => text.endsWith(" claimed"));
}

function flowProps(): RewardClaimFlowProps {
	const [props] = claimFlow.mock.lastCall ?? [];
	if (props === undefined) {
		throw new Error("the claim flow was not rendered");
	}
	return props;
}

beforeEach((): void => {
	vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
	vi.setSystemTime(NOW_MS);
	refetch.mockResolvedValue(undefined);
	answer(reward());
});

afterEach((): void => {
	cleanup();
	vi.clearAllMocks();
	vi.useRealTimers();
});

describe("RewardDetailView: a reward it cannot show", () => {
	it("says the reward is unavailable and offers the catalog instead", () => {
		answer(undefined);
		renderView();

		expect(screen.getByRole("heading", { name: "Reward unavailable" })).toBeTruthy();
		expect(screen.getByRole("link", { name: "Browse other offers" }).getAttribute("href")).toBe(ROUTES.dashboard.browse);
	});
});

describe("RewardDetailView: time left", () => {
	it.each([
		["more than a week", 10 * DAY_MS, null],
		["a few days", 3 * DAY_MS, "(3 days left)"],
		["a week exactly", 7 * DAY_MS, "(7 days left)"],
		["under a day", 12 * HOUR_MS, "(Ends within a day)"],
		// Not expired yet (that needs the end to have passed), but no time is left to count.
		["this very moment", 0, null],
	])("words an offer ending in %s", (_label, remainingMs, wording) => {
		answer(reward({ expiryDate: NOW_MS + remainingMs }));
		renderView();

		const ends = screen.getByText(/^Ends /u);
		if (wording === null) {
			expect(ends.textContent).not.toMatch(/left|within/u);
		} else {
			expect(ends.textContent).toContain(wording);
		}
	});

	it("flags an offer ending within three days as ending soon, and one ending in a week not", () => {
		answer(reward({ expiryDate: NOW_MS + 3 * DAY_MS }));
		renderView();
		expect(screen.getByText("Ending soon")).toBeTruthy();
		cleanup();

		answer(reward({ expiryDate: NOW_MS + 7 * DAY_MS }));
		renderView();
		expect(screen.queryByText("Ending soon")).toBeNull();
	});

	it("shows an ended offer as expired, with no time left and no claim flow", () => {
		answer(reward({ expiryDate: NOW_MS - HOUR_MS }));
		renderView();

		expect(screen.getByText("Expired")).toBeTruthy();
		expect(screen.getByText(/^Ended /u).textContent).not.toContain("(");
		expect(screen.getByText("This reward has expired.")).toBeTruthy();
		expect(claimFlow).not.toHaveBeenCalled();
	});

	it("re-checks the clock every minute, so an offer that ends while open turns expired", () => {
		answer(reward({ expiryDate: NOW_MS + 30_000 }));
		renderView();
		expect(screen.queryByText("Expired")).toBeNull();

		act((): void => {
			vi.advanceTimersByTime(MINUTE_MS);
		});

		expect(screen.getByText("Expired")).toBeTruthy();
	});
});

describe("RewardDetailView: stock and popularity", () => {
	it("flags low stock and counts the claims so far", () => {
		answer(reward({ quantityRemaining: 10, quantityTotal: 100, claimCount: 1_234 }));
		renderView();

		expect(screen.getByText("Almost gone")).toBeTruthy();
		expect(claimCountLine()).toBe("1,234 claimed");
	});

	it("does not call stock low above a fifth left, and hides the count before the first claim", () => {
		answer(reward({ quantityRemaining: 21, quantityTotal: 100, claimCount: 0 }));
		renderView();

		expect(screen.queryByText("Almost gone")).toBeNull();
		expect(claimCountLine()).toBeUndefined();
	});

	it("leaves the merchant line out when the reward has no merchant name", () => {
		answer(reward({ tenantName: undefined }));
		renderView();

		expect(screen.queryByText("Offered by")).toBeNull();
	});
});

describe("RewardDetailView: the claim flow's signals", () => {
	it("re-reads the reward when a claim fails (stock or expiry may have moved)", () => {
		renderView();

		act((): void => {
			flowProps().onClaimFailed();
		});

		expect(refetch).toHaveBeenCalledTimes(1);
	});

	it("keeps the flow open for the holder of the last unit, even as the reward reads sold out", () => {
		renderView();
		act((): void => {
			flowProps().onHoldChanged(true);
		});
		expect(refetch).toHaveBeenCalledTimes(1);

		// The refetch answers: the held unit was the last one.
		answer(reward({ quantityRemaining: 0 }));
		act((): void => {
			flowProps().onMessage("Your unit is held");
		});

		expect(screen.getByText("Sold out")).toBeTruthy();
		expect(screen.getByText("claim flow")).toBeTruthy();
		expect(screen.getByText("Your unit is held")).toBeTruthy();
	});

	it("keeps a held unit claimable after the customer's tier dropped below the reward", () => {
		answer(reward({ minimumTier: "GOLD" }));
		renderView({ enabled: true, viewerTier: "GOLD" });
		act((): void => {
			flowProps().onHoldChanged(true);
		});

		cleanup();
		claimFlow.mockClear();
		answer(reward({ minimumTier: "GOLD" }));
		renderView({ enabled: true, viewerTier: "SILVER" });

		expect(screen.getByText("locked panel")).toBeTruthy();
	});

	it("closes the flow again once the hold ends on a sold-out reward", () => {
		renderView();
		act((): void => {
			flowProps().onHoldChanged(true);
		});
		answer(reward({ quantityRemaining: 0 }));
		act((): void => {
			flowProps().onHoldChanged(false);
		});

		expect(screen.getByText("This reward is sold out. Browse other offers.")).toBeTruthy();
		expect(screen.queryByText("claim flow")).toBeNull();
	});
});

describe("RewardDetailView: sharing", () => {
	it("offers a share link on a claimable reward with referrals on", () => {
		answer(reward({ referralsEnabled: true }));
		renderView();

		expect(share).toHaveBeenCalledWith(expect.objectContaining({ rewardId: REWARD_ID }));
	});

	it.each([
		["referrals are off", reward({ referralsEnabled: false }), undefined],
		["the reward is sold out", reward({ referralsEnabled: true, quantityRemaining: 0 }), undefined],
		["the reward is above the customer's tier", reward({ referralsEnabled: true, minimumTier: "GOLD" }), { enabled: true, viewerTier: "BRONZE" } satisfies TierAvailability],
	])("offers no share link when %s", (_label, shown, tiers) => {
		answer(shown);
		renderView(tiers);

		expect(share).not.toHaveBeenCalled();
	});
});
