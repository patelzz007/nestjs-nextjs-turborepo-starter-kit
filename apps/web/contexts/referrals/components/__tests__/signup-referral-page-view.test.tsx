// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ApiPaginatedMetaSchema, epochMs, type ApiPaginatedMeta, type SignupReferralDashboard, type SignupReferralRefereeItem } from "@workspace/shared";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { REFEREES_LOADING_LABELS, REFERRAL_CODE_LOADING_LABELS } from "@/components/loading/loading-labels";
import { SignupReferralPageView } from "@/contexts/referrals/components/signup-referral-page-view";
import { countSlots, expectSingleLoadingStatus } from "@/testing/skeleton";
import { ClientTestProviders } from "@workspace/client/testing/client-test-providers";

const EXPIRES_AT = 1_800_000_000_000;
const JOINED_AT = 1_799_000_000_000;

interface DashboardQueryStub {
	readonly data: { readonly data: SignupReferralDashboard } | undefined;
}

interface RefereesQueryStub {
	readonly data: { readonly data: readonly SignupReferralRefereeItem[]; readonly meta: ApiPaginatedMeta } | undefined;
	readonly isLoading?: boolean;
}

const { dashboardUseQuery, refereesUseQuery } = vi.hoisted(() => ({
	dashboardUseQuery: vi.fn<() => DashboardQueryStub>(),
	refereesUseQuery: vi.fn<() => RefereesQueryStub>(),
}));

const toastError = vi.hoisted(() => vi.fn<(message: { readonly title: string; readonly description?: string }) => void>());
vi.mock("@workspace/ui/components/toast", async (importOriginal) => {
	const actual = await importOriginal<typeof import("@workspace/ui/components/toast")>();
	return { ...actual, toastMessage: { ...actual.toastMessage, error: toastError } };
});

vi.mock("next/navigation", () => ({
	useRouter: (): { readonly push: () => void } => ({ push: () => undefined }),
}));

vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({ api: { auth: { signupReferralsDashboard: { useQuery: dashboardUseQuery }, signupReferralsReferees: { useQuery: refereesUseQuery } } } }),
}));

function meta(total: number): ApiPaginatedMeta {
	return ApiPaginatedMetaSchema.parse({
		correlationId: "test",
		timestamp: EXPIRES_AT,
		limit: 10,
		total,
		page: 1,
		totalPages: 1,
		nextCursor: null,
		hasNext: false,
		hasPrevious: false,
	});
}

/** How long the view keeps "Copied" on the button (mirrors the view's constant). */
const COPIED_FEEDBACK_MS = 2_000;

const REFEREE: SignupReferralRefereeItem = { fullName: "Carol Referee", createdAt: epochMs(JOINED_AT), status: "not_redeemed" };

interface PagedMetaFixture {
	readonly total: number;
	readonly hasNext: boolean;
	readonly nextCursor: string | null;
}

function pagedMeta({ total, hasNext, nextCursor }: PagedMetaFixture): ApiPaginatedMeta {
	return ApiPaginatedMetaSchema.parse({ correlationId: "test", timestamp: EXPIRES_AT, limit: 10, total, page: 1, totalPages: 2, nextCursor, hasNext, hasPrevious: false });
}

/** The page's query string, as an object. */
function currentParams(): Record<string, string> {
	return Object.fromEntries(new URLSearchParams(window.location.search));
}

/** The referral code as it reads on screen (and as a selection copies it): the groups' text joined, nothing added. */
function displayedCode(): string | null | undefined {
	return document.querySelector("[data-slot=referral-code]")?.textContent;
}

function showDashboard(dashboard: SignupReferralDashboard): void {
	dashboardUseQuery.mockReturnValue({ data: { data: dashboard } });
}

beforeEach((): void => {
	window.history.replaceState(null, "", "/dashboard/referrals");
	refereesUseQuery.mockReturnValue({ data: { data: [], meta: meta(0) } });
});

afterEach((): void => {
	cleanup();
	vi.clearAllMocks();
});

describe("SignupReferralPageView code panel", () => {
	it("offers the copy control only for an active code", () => {
		showDashboard({ code: "AB23CD45", expiresAt: epochMs(EXPIRES_AT), shareable: true, codeState: "active" });
		render(<SignupReferralPageView />, { wrapper: ClientTestProviders });

		expect(displayedCode()).toBe("AB23CD45");
		expect(screen.getByRole("button", { name: /copy code/i })).toBeDefined();
		expect(screen.getByText(/valid until/i)).toBeDefined();
	});

	it("shows the code in two groups split by space, never by a character the API would reject", () => {
		showDashboard({ code: "AB23CD45", expiresAt: epochMs(EXPIRES_AT), shareable: true, codeState: "active" });
		render(<SignupReferralPageView />, { wrapper: ClientTestProviders });

		const groups = [...(document.querySelector("[data-slot=referral-code]")?.children ?? [])].map((group) => group.textContent);
		expect(groups).toEqual(["AB23", "CD45"]);
		expect(displayedCode()).not.toMatch(/[\s-]/);
	});

	it("labels an expired code and does not let it be copied", () => {
		showDashboard({ code: "AB23CD45", expiresAt: epochMs(EXPIRES_AT), shareable: false, codeState: "expired" });
		render(<SignupReferralPageView />, { wrapper: ClientTestProviders });

		expect(displayedCode()).toBe("AB23CD45");
		expect(screen.getByText("Code expired")).toBeDefined();
		expect(screen.queryByRole("button", { name: /copy code/i })).toBeNull();
		expect(screen.getByText(/^Expired/)).toBeDefined();
	});

	it("labels a deactivated owner's code as unavailable, not expired", () => {
		showDashboard({ code: "AB23CD45", expiresAt: epochMs(EXPIRES_AT), shareable: false, codeState: "unavailable" });
		render(<SignupReferralPageView />, { wrapper: ClientTestProviders });

		expect(screen.getByText("Code unavailable")).toBeDefined();
		expect(screen.queryByText("Code expired")).toBeNull();
		expect(screen.queryByRole("button", { name: /copy code/i })).toBeNull();
	});

	it("explains a code that is not issued yet without inventing one", () => {
		showDashboard({ code: null, expiresAt: null, shareable: false, codeState: "pending" });
		render(<SignupReferralPageView />, { wrapper: ClientTestProviders });

		expect(screen.getByText("Your code is not ready yet.")).toBeDefined();
		expect(screen.queryByRole("button", { name: /copy code/i })).toBeNull();
	});
});

describe("SignupReferralPageView referee list", () => {
	beforeEach((): void => {
		showDashboard({ code: "AB23CD45", expiresAt: epochMs(EXPIRES_AT), shareable: true, codeState: "active" });
	});

	it("shows each referee's name and status label, never an email", () => {
		refereesUseQuery.mockReturnValue({
			data: {
				data: [
					{ fullName: "Carol Referee", createdAt: epochMs(JOINED_AT), status: "not_redeemed" },
					{ fullName: "Bob Referee", createdAt: epochMs(JOINED_AT - 1), status: "redeemed" },
				],
				meta: meta(2),
			},
		});
		render(<SignupReferralPageView />, { wrapper: ClientTestProviders });

		expect(screen.getByText("Carol Referee")).toBeDefined();
		expect(screen.getByText("Not redeemed")).toBeDefined();
		expect(screen.getByText("Redeemed")).toBeDefined();
		expect(screen.queryByText(/@/)).toBeNull();
	});

	it("shows the empty state when no one has registered with the code", () => {
		render(<SignupReferralPageView />, { wrapper: ClientTestProviders });

		expect(screen.getByText("No one has registered with your code yet.")).toBeDefined();
		// The illustration is decorative; the empty state has exactly one copy control — the code panel's.
		expect(document.querySelector("[data-slot=empty] svg[aria-hidden=true]")).not.toBeNull();
		expect(screen.getAllByRole("button", { name: /copy code/i })).toHaveLength(1);
	});
});

describe("SignupReferralPageView copying the code", () => {
	const writeText = vi.fn<(text: string) => Promise<void>>();

	beforeEach((): void => {
		writeText.mockResolvedValue(undefined);
		Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
	});

	afterEach((): void => {
		vi.useRealTimers();
	});

	it("copies the shareable code, says so, then returns to the copy label", async () => {
		vi.useFakeTimers({ toFake: ["setTimeout"] });
		showDashboard({ code: "AB23CD45", expiresAt: epochMs(EXPIRES_AT), shareable: true, codeState: "active" });
		render(<SignupReferralPageView />, { wrapper: ClientTestProviders });

		fireEvent.click(screen.getByRole("button", { name: /copy code/i }));
		await act(async (): Promise<void> => {
			await Promise.resolve();
		});

		expect(writeText).toHaveBeenCalledWith("AB23CD45");
		expect(screen.getByRole("button", { name: "Copied" })).toBeDefined();

		act((): void => {
			vi.advanceTimersByTime(COPIED_FEEDBACK_MS);
		});
		expect(screen.getByRole("button", { name: /copy code/i })).toBeDefined();
	});

	it("tells the member when the browser refuses the clipboard, and keeps the copy label", async () => {
		writeText.mockRejectedValue(new Error("denied"));
		showDashboard({ code: "AB23CD45", expiresAt: epochMs(EXPIRES_AT), shareable: true, codeState: "active" });
		render(<SignupReferralPageView />, { wrapper: ClientTestProviders });

		fireEvent.click(screen.getByRole("button", { name: /copy code/i }));

		await waitFor((): void => {
			expect(toastError).toHaveBeenCalledWith({ title: "Could not copy the code", description: "Select the code and copy it by hand." });
		});
		expect(screen.queryByRole("button", { name: "Copied" })).toBeNull();
	});
});

describe("SignupReferralPageView paging the referees", () => {
	beforeEach((): void => {
		showDashboard({ code: "AB23CD45", expiresAt: epochMs(EXPIRES_AT), shareable: true, codeState: "active" });
	});

	it("moves to the next page with the API's cursor, and back to the first page", async () => {
		refereesUseQuery.mockReturnValue({ data: { data: [REFEREE], meta: pagedMeta({ total: 12, hasNext: true, nextCursor: "cursor-2" }) } });
		render(<SignupReferralPageView />, { wrapper: ClientTestProviders });

		expect(screen.getByText("12")).toBeDefined();
		expect(screen.getByRole("button", { name: "Previous" }).hasAttribute("disabled")).toBe(true);

		fireEvent.click(screen.getByRole("button", { name: "Next" }));
		// The URL is written asynchronously (nuqs batches its updates).
		await waitFor((): void => {
			expect(currentParams()).toEqual({ page: "2", cursor: "cursor-2" });
		});

		fireEvent.click(screen.getByRole("button", { name: "Previous" }));
		await waitFor((): void => {
			expect(currentParams()).toEqual({});
		});
	});

	it("offers no next page on the last one", () => {
		window.history.replaceState(null, "", "/dashboard/referrals?page=2");
		refereesUseQuery.mockReturnValue({ data: { data: [REFEREE], meta: pagedMeta({ total: 11, hasNext: false, nextCursor: null }) } });
		render(<SignupReferralPageView />, { wrapper: ClientTestProviders });

		expect(screen.getByRole("button", { name: "Next" }).hasAttribute("disabled")).toBe(true);
		expect(screen.getByRole("button", { name: "Previous" }).hasAttribute("disabled")).toBe(false);
	});

	it("shows a dash for the count until the referees arrive", () => {
		refereesUseQuery.mockReturnValue({ data: undefined, isLoading: true });
		render(<SignupReferralPageView />, { wrapper: ClientTestProviders });

		expect(screen.getByText("—")).toBeDefined();
	});
});

describe("SignupReferralPageView loading", () => {
	it("shows a code-shaped skeleton, announced once, until the code dashboard arrives", () => {
		dashboardUseQuery.mockReturnValue({ data: undefined });
		render(<SignupReferralPageView />, { wrapper: ClientTestProviders });

		expectSingleLoadingStatus(REFERRAL_CODE_LOADING_LABELS.loading);
		expect(screen.queryByRole("button", { name: /copy code/i })).toBeNull();
	});

	it("shows referee-row skeletons while the list loads, never the empty state", () => {
		showDashboard({ code: "AB23CD45", expiresAt: epochMs(EXPIRES_AT), shareable: true, codeState: "active" });
		refereesUseQuery.mockReturnValue({ data: undefined, isLoading: true });
		const { container } = render(<SignupReferralPageView />, { wrapper: ClientTestProviders });

		expectSingleLoadingStatus(REFEREES_LOADING_LABELS.loading);
		expect(countSlots(container, "referee-row-skeleton")).toBeGreaterThan(0);
		expect(screen.queryByText("No one has registered with your code yet.")).toBeNull();
	});
});
