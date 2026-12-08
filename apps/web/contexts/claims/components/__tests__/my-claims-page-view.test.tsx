// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { flushUrlUpdates } from "@workspace/client/testing/flush-url-updates";
import { LIST_SLOT_INDEX } from "@workspace/shared";
import type { apiRouter } from "@workspace/client/lib/api/endpoints";
import type { Envelope, RewardClaimResponse } from "@workspace/shared";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { WALLET_CLAIMS_LOADING_LABELS } from "@/components/loading/loading-labels";
import { MyClaimsPageView } from "@/contexts/claims/components/my-claims-page-view";
import { expectSingleLoadingStatus } from "@/testing/skeleton";
import { ClientTestProviders } from "@workspace/client/testing/client-test-providers";
import { WALLET_CLAIMS_PAGE_SIZE } from "@/contexts/claims/url-state/wallet-claims";
import { buildRewardClaimResponse, claimsPageEnvelope } from "@/testing/claim";

type ClaimsPage = Envelope<RewardClaimResponse[]>;
type ClaimsListInput = Parameters<typeof apiRouter.claims.list.queryKey>[0];

interface ClaimsListOptions {
	readonly initialData?: ClaimsPage;
}

interface ClaimsQueryState {
	readonly data: ClaimsPage | undefined;
	readonly isLoading: boolean;
	readonly isError: boolean;
	readonly refetch: () => Promise<void>;
}

const { claimsListQuery, refetch } = vi.hoisted(() => ({
	claimsListQuery: vi.fn<(input: ClaimsListInput, options?: ClaimsListOptions) => ClaimsQueryState>(),
	refetch: vi.fn<() => Promise<void>>(),
}));

vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({ api: { claims: { list: { useQuery: claimsListQuery } } } }),
}));

const PATH = "/dashboard/wallet";
const NEXT_CURSOR = "claims-after-page-1";
const TOTAL_CLAIMS = 45;
const READY_TO_REDEEM = 7;

/** One claim on screen — far fewer than the account holds. */
const PAGE_ONE: ClaimsPage = claimsPageEnvelope({
	claims: [buildRewardClaimResponse({ rewardTitle: "Free latte", status: "REDEEMED" })],
	total: TOTAL_CLAIMS,
	limit: WALLET_CLAIMS_PAGE_SIZE,
	nextCursor: NEXT_CURSOR,
});
const READY_COUNT: ClaimsPage = claimsPageEnvelope({ claims: [buildRewardClaimResponse()], total: READY_TO_REDEEM, limit: 1 });

function isCountQuery(input: ClaimsListInput): boolean {
	return input.filter?.status !== undefined;
}

function answer(page: ClaimsQueryState, readyCount: ClaimsQueryState): void {
	claimsListQuery.mockImplementation((input: ClaimsListInput): ClaimsQueryState => (isCountQuery(input) ? readyCount : page));
}

function loaded(data: ClaimsPage): ClaimsQueryState {
	return { data, isLoading: false, isError: false, refetch };
}

function statValue(label: string): string | null | undefined {
	return screen.getByText(label).nextElementSibling?.textContent;
}

function renderAt(query: string): void {
	window.history.replaceState(null, "", `${PATH}${query}`);
	render(<MyClaimsPageView initialPage={{ stateKey: "", data: PAGE_ONE }} initialReadyCount={READY_COUNT} />, { wrapper: ClientTestProviders });
}

beforeEach((): void => {
	refetch.mockResolvedValue(undefined);
	answer(loaded(PAGE_ONE), loaded(READY_COUNT));
});

afterEach((): void => {
	cleanup();
	vi.resetAllMocks();
	vi.restoreAllMocks();
	window.history.replaceState(null, "", "/");
});

describe("MyClaimsPageView, one page with a claim to show", () => {
	it("links a pending claim to its QR, and draws no pager for a single page", () => {
		const single = claimsPageEnvelope({ claims: [buildRewardClaimResponse({ rewardTitle: "Free scone", status: "PENDING" })], total: 1, limit: WALLET_CLAIMS_PAGE_SIZE });
		answer(loaded(single), loaded(READY_COUNT));
		window.history.replaceState(null, "", PATH);
		render(<MyClaimsPageView initialPage={{ stateKey: "", data: single }} initialReadyCount={READY_COUNT} />, { wrapper: ClientTestProviders });

		expect(screen.getByRole("link", { name: "Show QR" })).toBeTruthy();
		expect(screen.getByText(/^Use by /)).toBeTruthy();
		expect(screen.queryByRole("navigation", { name: "Wallet pages" })).toBeNull();
	});

	it("gives a claim that can no longer be redeemed no QR and no use-by date", () => {
		const single = claimsPageEnvelope({ claims: [buildRewardClaimResponse({ rewardTitle: "Free scone", status: "REDEEMED" })], total: 1, limit: WALLET_CLAIMS_PAGE_SIZE });
		answer(loaded(single), loaded(READY_COUNT));
		window.history.replaceState(null, "", PATH);
		render(<MyClaimsPageView initialPage={{ stateKey: "", data: single }} initialReadyCount={READY_COUNT} />, { wrapper: ClientTestProviders });

		expect(screen.queryByRole("link", { name: "Show QR" })).toBeNull();
		expect(screen.queryByText(/^Use by /)).toBeNull();
	});
});

describe("MyClaimsPageView", () => {
	it("shows the server's account-wide counts, not a count of the page on screen", () => {
		renderAt("");

		expect(statValue("Total claims")).toBe(String(TOTAL_CLAIMS));
		expect(statValue("Ready to redeem")).toBe(String(READY_TO_REDEEM));
	});

	it("queries the URL's page and seeds only the matching state with the server's page", () => {
		renderAt("");

		const pageCall = claimsListQuery.mock.calls.find(([input]) => !isCountQuery(input));
		expect(pageCall?.[LIST_SLOT_INDEX.first]).toEqual({ page: 1, limit: WALLET_CLAIMS_PAGE_SIZE });
		expect(pageCall?.[LIST_SLOT_INDEX.second]?.initialData).toBe(PAGE_ONE);

		cleanup();
		claimsListQuery.mockClear();
		renderAt("?page=2");
		const secondPageCall = claimsListQuery.mock.calls.find(([input]) => !isCountQuery(input));
		expect(secondPageCall?.[LIST_SLOT_INDEX.first]).toEqual({ page: 2, limit: WALLET_CLAIMS_PAGE_SIZE });
		expect(secondPageCall?.[LIST_SLOT_INDEX.second]?.initialData).toBeUndefined();
	});

	it("pages forward with the response's keyset cursor", async () => {
		renderAt("");

		fireEvent.click(screen.getByRole("button", { name: "Next" }));

		await flushUrlUpdates();
		expect(window.location.search).toBe(`?page=2&cursor=${NEXT_CURSOR}`);
	});

	it("pages back to the first page, dropping the cursor, and cannot go back from there", async () => {
		renderAt(`?page=2&cursor=${NEXT_CURSOR}`);

		fireEvent.click(screen.getByRole("button", { name: "Previous" }));

		await flushUrlUpdates();
		expect(window.location.search).toBe("");
		expect(screen.getByRole("button", { name: "Previous" }).hasAttribute("disabled")).toBe(true);
	});

	it("shows a placeholder, never a guess, while a count is still loading", () => {
		answer(loaded(PAGE_ONE), { data: undefined, isLoading: true, isError: false, refetch });
		renderAt("");

		expect(statValue("Ready to redeem")).toBe("—");
	});

	it("shows claim-row skeletons, announced once, while the page of claims loads", () => {
		answer({ data: undefined, isLoading: true, isError: false, refetch }, loaded(READY_COUNT));
		renderAt("");

		expectSingleLoadingStatus(WALLET_CLAIMS_LOADING_LABELS.loading);
		expect(screen.queryByText("No claims yet")).toBeNull();
	});

	it("shows a distinct error state with a retry when the claims cannot be loaded", () => {
		answer({ data: undefined, isLoading: false, isError: true, refetch }, loaded(READY_COUNT));
		renderAt("");

		expect(screen.getByRole("heading", { name: "Couldn't load your claims" })).toBeTruthy();
		expect(screen.queryByText("No claims yet")).toBeNull();

		fireEvent.click(screen.getByRole("button", { name: "Try again" }));
		expect(refetch).toHaveBeenCalledTimes(1);
	});

	it("shows the empty state only for an account with no claims", () => {
		const empty = claimsPageEnvelope({ claims: [], total: 0, limit: WALLET_CLAIMS_PAGE_SIZE });
		answer(loaded(empty), loaded(claimsPageEnvelope({ claims: [], total: 0, limit: 1 })));
		renderAt("");

		expect(screen.getByRole("heading", { name: "No claims yet" })).toBeTruthy();
	});
});
