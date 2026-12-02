// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MerchantRewardDetailPageView } from "@/contexts/rewards/components/merchant-reward-detail-page-view";
import { MERCHANT_REWARD_LOADING_LABELS } from "@/components/loading/merchant-page-skeletons";
import { renderWithAuthorization, TEST_ORG_SLUG } from "@/testing/authorization";
import { busyRegionAnnouncements } from "@/testing/skeleton";
import { contextQueryState, TWO_STORE_CONTEXT } from "@/testing/tenant-context";
import { rewardFixture } from "@/testing/rewards";
import { tenantRoutes } from "@/lib/routes";
import { ApiError } from "@workspace/client/lib/api/use-api";
import { epochMs, MERCHANT_CAPABILITY, type RewardResponse } from "@workspace/shared";
import { toastMessage } from "@workspace/ui/components/toast";

const REWARD_ID = "0b6e2c1a-3d4f-4a5b-8c9d-1e2f3a4b5c6d";

const { rewardQuery, audienceQuery, publishMutation, publish, tiersAvailability, setMinimumTier } = vi.hoisted(() => ({
	rewardQuery: vi.fn(),
	audienceQuery: vi.fn(),
	publishMutation: vi.fn<(options: { readonly onSuccess: (response: { readonly data: RewardResponse }) => void; readonly onError: () => void }) => object>(),
	publish: vi.fn(),
	tiersAvailability: vi.fn((): object => ({ data: { data: { enabled: false } } })),
	setMinimumTier: vi.fn(),
}));

vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({
		api: {
			tiers: { availability: { useQuery: tiersAvailability } },
			tenants: {
				rewards: {
					get: { useQuery: rewardQuery },
					audience: { useQuery: audienceQuery },
					publish: { useMutation: publishMutation },
					setMinimumTier: { useMutation: (): object => ({ mutate: setMinimumTier, isPending: false }) },
				},
				context: { useQuery: (): object => contextQueryState(TWO_STORE_CONTEXT) },
				listMembers: { useQuery: (): object => ({ data: { data: [] }, isLoading: false }) },
			},
			// The reward page's "Shared with" card (ADR 067): nothing shared yet.
			tenantAccess: {
				shares: { useQuery: (): object => ({ data: { data: [] }, isLoading: false }) },
				share: { useMutation: (): object => ({ mutate: vi.fn(), reset: vi.fn(), isPending: false, error: null }) },
				unshare: { useMutation: (): object => ({ mutate: vi.fn(), reset: vi.fn(), isPending: false, error: null }) },
			},
		},
	}),
}));

/** jsdom has no ResizeObserver; the gallery observes its size. */
class ResizeObserverStub {
	public observe(): void {
		return;
	}
	public unobserve(): void {
		return;
	}
	public disconnect(): void {
		return;
	}
}

const DRAFT: RewardResponse = rewardFixture({
	id: REWARD_ID,
	title: "Free latte",
	description: "One free latte with any breakfast set.",
	rewardType: "DISCOUNT",
	rewardValue: 20,
	freeItem: null,
	termsConditions: "Dine-in only.",
	startDate: epochMs(1_793_491_200_000),
	quantityTotal: 100,
	quantityRemaining: 80,
	claimCount: 20,
	redemptionCount: 10,
	category: "cafe",
	rules: { minSpendMyr: 30, maxUsePerUser: 2 },
	status: "DRAFT",
});

function rewardReturns(state: object): void {
	rewardQuery.mockReturnValue({ data: undefined, isSuccess: false, isError: false, error: null, refetch: vi.fn(), ...state });
}

function renderPage(): void {
	renderWithAuthorization(<MerchantRewardDetailPageView tenantSlug={TEST_ORG_SLUG} rewardId={REWARD_ID} />, { role: "OWNER" });
}

beforeEach((): void => {
	vi.stubGlobal("ResizeObserver", ResizeObserverStub);
	rewardReturns({ data: { data: DRAFT }, isSuccess: true });
	publishMutation.mockReturnValue({ mutate: publish, isPending: false });
	audienceQuery.mockReturnValue({ data: undefined });
	tiersAvailability.mockReturnValue({ data: { data: { enabled: false } } });
});

afterEach((): void => {
	cleanup();
	vi.clearAllMocks();
	vi.unstubAllGlobals();
});

describe("MerchantRewardDetailPageView", () => {
	it("leads with the offer, the title and what the status means", () => {
		renderPage();

		expect(screen.getByText("20% off")).toBeTruthy();
		expect(screen.getByRole("heading", { level: 1, name: "Free latte" })).toBeTruthy();
		expect(screen.getByText("One free latte with any breakfast set.")).toBeTruthy();
		expect(document.querySelector('[data-slot="reward-status-note"]')?.textContent).toContain("Only your team can see this draft");
	});

	it("shows how the reward is doing: claims, redemptions and stock", () => {
		renderPage();
		const performance = within(screen.getByRole("region", { name: "Performance" }));

		expect(performance.getByText("Claimed").nextElementSibling?.textContent).toBe("20");
		expect(performance.getByText("Redeemed").nextElementSibling?.textContent).toBe("10");
		expect(performance.getByText("80 of 100 left")).toBeTruthy();
	});

	it("lists every detail in words, and the terms beside them", () => {
		renderPage();
		const details = within(screen.getByRole("region", { name: "Details" }));

		expect(details.getByText("1 Nov 2026 – 14 Nov 2026")).toBeTruthy();
		expect(details.getByText("Up to 2 times")).toBeTruthy();
		expect(details.getByText(/^RM\s?30\.00$/u)).toBeTruthy();
		expect(details.getByText("Bukit Katil").getAttribute("title")).toBe("Jonker Street Kitchen — Bukit Katil");
		expect(within(screen.getByRole("region", { name: "Terms and conditions" })).getByText("Dine-in only.")).toBeTruthy();
	});

	it("names a free item reward's item and its SKU, and no item for a discount", () => {
		renderPage();
		expect(within(screen.getByRole("region", { name: "Details" })).queryByText("Free item")).toBeNull();
		cleanup();

		rewardReturns({ data: { data: { ...DRAFT, rewardType: "FREE_ITEM", rewardValue: 1, freeItem: { name: "Latte (12 oz)", sku: "BEV-LATTE-12OZ" } } }, isSuccess: true });
		renderPage();
		const row = within(screen.getByRole("region", { name: "Details" })).getByText("Free item").nextElementSibling;
		expect(row?.textContent).toBe("Latte (12 oz) · SKU BEV-LATTE-12OZ");
	});

	it("has no minimum tier row while tiers are off", () => {
		renderPage();
		expect(within(screen.getByRole("region", { name: "Details" })).queryByText("Minimum tier")).toBeNull();
	});

	it("lets a manager change a live reward's minimum tier in place, without another review (ADR 085)", async () => {
		tiersAvailability.mockReturnValue({ data: { data: { enabled: true, viewerTier: "BRONZE" } } });
		rewardReturns({ data: { data: { ...DRAFT, status: "PUBLISHED" } }, isSuccess: true });
		renderPage();

		const select = screen.getByRole("combobox", { name: "Minimum tier" });
		expect(select.textContent).toContain("Every customer");
		fireEvent.click(select);
		const gold = await screen.findByRole("option", { name: "Gold and above" });
		fireEvent.pointerDown(gold, { pointerType: "mouse" });
		fireEvent.click(gold);
		expect(setMinimumTier).toHaveBeenCalledWith({ tenantSlug: TEST_ORG_SLUG, rewardId: REWARD_ID, minimumTier: "GOLD" });
	});

	it("shows the minimum tier read-only for a reward for chosen customers", () => {
		tiersAvailability.mockReturnValue({ data: { data: { enabled: true, viewerTier: "BRONZE" } } });
		rewardReturns({ data: { data: { ...DRAFT, audienceType: "SELECTED_CUSTOMERS" } }, isSuccess: true });
		audienceQuery.mockReturnValue({ data: { data: { audienceType: "SELECTED_CUSTOMERS", customers: [] } } });
		renderPage();

		expect(within(screen.getByRole("region", { name: "Details" })).getByText("Minimum tier").nextElementSibling?.textContent).toBe("Every customer");
		expect(screen.queryByRole("combobox", { name: "Minimum tier" })).toBeNull();
	});

	it("says who can claim: everyone, without reading an audience", () => {
		renderPage();
		const details = within(screen.getByRole("region", { name: "Details" }));

		expect(details.getByText("Who can claim").nextElementSibling?.textContent).toBe("Everyone");
		expect(audienceQuery).toHaveBeenCalledWith({ tenantSlug: TEST_ORG_SLUG, rewardId: REWARD_ID }, { enabled: false });
	});

	it("names the chosen customers of a private reward", () => {
		rewardReturns({ data: { data: rewardFixture({ ...DRAFT, audienceType: "SELECTED_CUSTOMERS" }) }, isSuccess: true });
		audienceQuery.mockReturnValue({
			data: {
				data: {
					audienceType: "SELECTED_CUSTOMERS",
					customers: [
						{ userId: "a", fullName: "Alice", maskedEmail: null, lastClaimedAt: 0, claimCount: 1 },
						{ userId: "b", fullName: "Bob", maskedEmail: null, lastClaimedAt: 0, claimCount: 1 },
					],
				},
			},
		});
		renderPage();
		const details = within(screen.getByRole("region", { name: "Details" }));

		expect(details.getByText("2 chosen customers")).toBeTruthy();
		expect(details.getByText("Alice, Bob")).toBeTruthy();
	});

	it("submits a draft for review from the page", () => {
		renderPage();

		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: "Submit for review" }));
		});

		expect(publish).toHaveBeenCalledWith({ tenantSlug: TEST_ORG_SLUG, rewardId: REWARD_ID });
	});

	it("says a draft went for review, or why it did not", () => {
		const toastSuccess = vi.spyOn(toastMessage, "success");
		const toastError = vi.spyOn(toastMessage, "error");
		renderPage();
		const [options] = publishMutation.mock.lastCall ?? [];

		act((): void => {
			options?.onSuccess({ data: { ...DRAFT, status: "PENDING_REVIEW" } });
		});
		expect(toastSuccess).toHaveBeenCalledWith({ title: "Submitted for review", description: "It's reviewed before it goes live." });

		act((): void => {
			options?.onError();
		});
		expect(toastError).toHaveBeenCalledWith({ title: "Not submitted", description: "Check your connection and try again." });
	});

	it("shows its progress while a draft is submitted", () => {
		publishMutation.mockReturnValue({ mutate: publish, isPending: true });
		renderPage();

		expect(screen.getByRole("button", { name: "Submitting…" }).hasAttribute("disabled")).toBe(true);
	});

	it("names the audience as 'chosen customers' while their names load", () => {
		rewardReturns({ data: { data: rewardFixture({ ...DRAFT, audienceType: "SELECTED_CUSTOMERS" }) }, isSuccess: true });
		renderPage();

		expect(within(screen.getByRole("region", { name: "Details" })).getByText("Chosen customers")).toBeTruthy();
	});

	it("follows the API's decision on what this member may do with this reward", () => {
		rewardReturns({ data: { data: rewardFixture({ ...DRAFT, viewerCapabilities: { update: false, publish: false } }) }, isSuccess: true });
		renderPage();

		expect(screen.queryByRole("button", { name: "Submit for review" })).toBeNull();
	});

	it("greys out an ended reward and offers neither editing nor review", () => {
		rewardReturns({ data: { data: { ...DRAFT, status: "EXPIRED" } }, isSuccess: true });
		renderPage();

		expect(screen.getByText("20% off").className).toContain("text-muted-foreground");
		expect(screen.queryByRole("link", { name: "Edit reward" })).toBeNull();
		expect(screen.queryByRole("button", { name: "Submit for review" })).toBeNull();
	});

	it("lets a member who may publish but not edit submit the draft, without an edit link", () => {
		rewardReturns({ data: { data: rewardFixture({ ...DRAFT, viewerCapabilities: { update: false, publish: true } }) }, isSuccess: true });
		renderWithAuthorization(<MerchantRewardDetailPageView tenantSlug={TEST_ORG_SLUG} rewardId={REWARD_ID} />, {
			role: "MANAGER",
			capabilities: [MERCHANT_CAPABILITY.viewRewards, MERCHANT_CAPABILITY.publishRewards],
		});

		expect(screen.getByRole("button", { name: "Submit for review" })).toBeTruthy();
		expect(screen.queryByRole("link", { name: "Edit reward" })).toBeNull();
	});

	it("leads back to the catalog", () => {
		renderPage();

		expect(screen.getByRole("link", { name: "Rewards" }).getAttribute("href")).toBe(tenantRoutes(TEST_ORG_SLUG).rewards.list);
	});

	it("draws the page's own skeleton — not 'reward not found' — while the reward resolves", () => {
		rewardReturns({});
		renderPage();

		expect(busyRegionAnnouncements()).toEqual([MERCHANT_REWARD_LOADING_LABELS.loading]);
		expect(screen.queryByText("Reward not found")).toBeNull();
	});

	it("says the reward was not found when the API answers 404 (no such reward at the member's stores)", () => {
		rewardReturns({ isError: true, error: new ApiError({ message: "Reward not found", statusCode: 404 }) });
		renderPage();

		expect(screen.getByRole("heading", { name: "Reward not found" })).toBeTruthy();
		expect(screen.getByRole("link", { name: "Back to rewards" }).getAttribute("href")).toBe(tenantRoutes(TEST_ORG_SLUG).rewards.list);
	});

	it("shows a load failure as an error with a retry, without leaking the server's message", () => {
		const refetch = vi.fn();
		rewardReturns({ isError: true, error: new ApiError({ message: "upstream timeout", statusCode: 504 }), refetch });
		renderPage();

		expect(screen.getByRole("heading", { name: "Could not load this reward" })).toBeTruthy();
		expect(screen.queryByText("upstream timeout")).toBeNull();
		fireEvent.click(screen.getByRole("button", { name: "Try again" }));
		expect(refetch).toHaveBeenCalled();
	});
});
