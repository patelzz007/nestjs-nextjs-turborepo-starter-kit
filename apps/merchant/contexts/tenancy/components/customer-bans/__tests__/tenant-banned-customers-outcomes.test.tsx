// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { ApiError } from "@workspace/client/lib/api/api-request";
import { resolveAuthErrorMessage } from "@workspace/client/lib/api/error-messages";
import { flushUrlUpdates } from "@workspace/client/testing/flush-url-updates";
import {
	ApiPaginatedMetaSchema,
	epochMs,
	MERCHANT_CAPABILITY,
	TENANT_CUSTOMER_BAN_LIST_DEFAULT_LIMIT,
	TenantCustomerBanResponseSchema,
	type ApiPaginatedMeta,
	type TenantCustomerBanResponse,
} from "@workspace/shared";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TenantBannedCustomersPageView } from "@/contexts/tenancy/components/customer-bans/tenant-banned-customers-page-view";
import { renderWithAuthorization, TEST_ORG_SLUG } from "@/testing/authorization";
import { testEnvelope } from "@/testing/envelope";

interface LiftOptions {
	readonly onSuccess: () => Promise<void>;
	readonly onError: (error: Error) => void;
}

interface BansState {
	query: object;
	outcome: "ok" | Error;
	settled: Promise<void>;
}

const state = vi.hoisted((): BansState => ({ query: {}, outcome: "ok", settled: Promise.resolve() }));
const { lifts, toastSuccess } = vi.hoisted(() => ({
	lifts: vi.fn<(input: object) => void>(),
	toastSuccess: vi.fn<(message: { readonly title: string }) => void>(),
}));

vi.mock("@workspace/ui/components/toast", async (importOriginal) => {
	const actual = await importOriginal<typeof import("@workspace/ui/components/toast")>();
	return { ...actual, toastMessage: { ...actual.toastMessage, success: toastSuccess } };
});
vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({
		api: {
			tenants: {
				customerBans: { useQuery: (): object => state.query },
				liftCustomerBan: {
					useMutation: (options: LiftOptions): object => ({
						isPending: false,
						mutate: (input: object): void => {
							lifts(input);
							if (state.outcome === "ok") {
								state.settled = options.onSuccess();
							} else {
								options.onError(state.outcome);
							}
						},
					}),
				},
			},
		},
	}),
}));

const BANNED_AT = epochMs(1_792_368_000_000);
const BAN: TenantCustomerBanResponse = TenantCustomerBanResponseSchema.parse({
	id: "0199a1b2-0000-7000-8000-0000000000b1",
	reason: "Showed a screenshot of a used voucher",
	bannedAt: BANNED_AT,
	bannedBy: null,
	source: { redemptionId: "0199a1b2-0000-7000-8000-0000000000d1", rewardTitle: "Free latte", redeemedAt: BANNED_AT },
});

function meta(page: number, totalPages: number, nextCursor: string | null): ApiPaginatedMeta {
	return ApiPaginatedMetaSchema.parse({
		correlationId: "",
		timestamp: BANNED_AT,
		limit: TENANT_CUSTOMER_BAN_LIST_DEFAULT_LIMIT,
		total: totalPages * TENANT_CUSTOMER_BAN_LIST_DEFAULT_LIMIT,
		page,
		totalPages,
		nextCursor,
		hasNext: page < totalPages,
		hasPrevious: page > 1,
	});
}

function renderPage(query = "", canLift = true): void {
	window.history.replaceState(null, "", `/t/${TEST_ORG_SLUG}/settings/banned-customers${query}`);
	renderWithAuthorization(
		<TenantBannedCustomersPageView tenantSlug={TEST_ORG_SLUG} />,
		canLift ? { role: "OWNER" } : { role: "MANAGER", capabilities: [MERCHANT_CAPABILITY.viewCustomerBans] },
	);
}

const REFUSED = new ApiError({ message: "Ban already lifted", error: "CONFLICT", statusCode: 409 });

beforeEach((): void => {
	state.query = { data: testEnvelope([BAN], meta(1, 1, null)), isLoading: false, isError: false, error: null };
	state.outcome = "ok";
	state.settled = Promise.resolve();
});

afterEach((): void => {
	cleanup();
	vi.clearAllMocks();
	window.history.replaceState(null, "", "/");
});

describe("TenantBannedCustomersPageView: lifting a ban", () => {
	it("lifts the ban and says the customer is welcome again", async () => {
		renderPage();

		await act(async (): Promise<void> => {
			fireEvent.click(screen.getByRole("button", { name: "Lift ban" }));
			await state.settled;
		});

		expect(lifts).toHaveBeenCalledWith({ tenantSlug: TEST_ORG_SLUG, banId: BAN.id });
		expect(toastSuccess).toHaveBeenCalledWith({ title: "Ban lifted", description: "The customer can claim and redeem your rewards again." });
	});

	it("shows why a ban could not be lifted, on its row", () => {
		state.outcome = REFUSED;
		renderPage();

		fireEvent.click(screen.getByRole("button", { name: "Lift ban" }));

		expect(screen.getByRole("alert").textContent).toBe(resolveAuthErrorMessage(REFUSED));
	});

	it("offers no lift to a member who may only see bans, and names no one for a ban without its author", () => {
		renderPage("", false);

		expect(screen.queryByRole("button", { name: "Lift ban" })).toBeNull();
		expect(screen.getByText(/^Banned /u, { selector: "p" }).textContent).not.toContain(" by ");
	});
});

describe("TenantBannedCustomersPageView: the list", () => {
	it("shows placeholders while loading, the reason when it fails, and plain words when it is empty", () => {
		state.query = { data: undefined, isLoading: true, isError: false, error: null };
		renderPage();
		expect(screen.queryByRole("button", { name: "Lift ban" })).toBeNull();
		cleanup();

		state.query = { data: undefined, isLoading: false, isError: true, error: REFUSED };
		renderPage();
		expect(screen.getByRole("alert").textContent).toBe(resolveAuthErrorMessage(REFUSED));
		cleanup();

		state.query = { data: testEnvelope([], meta(1, 1, null)), isLoading: false, isError: false, error: null };
		renderPage();
		expect(screen.getByRole("heading", { name: "No banned customers" })).toBeTruthy();
	});

	it("pages forward with the cursor and back to the first page", async () => {
		state.query = { data: testEnvelope([BAN], meta(1, 2, "cursor-2")), isLoading: false, isError: false, error: null };
		renderPage();
		expect(screen.getByText("Page 1 of 2")).toBeTruthy();

		fireEvent.click(screen.getByRole("button", { name: "Next" }));
		await flushUrlUpdates();
		expect(new URLSearchParams(window.location.search).get("page")).toBe("2");
		cleanup();

		state.query = { data: testEnvelope([BAN], meta(2, 2, null)), isLoading: false, isError: false, error: null };
		renderPage("?page=2");
		fireEvent.click(screen.getByRole("button", { name: "Previous" }));
		await waitFor((): void => {
			expect(new URLSearchParams(window.location.search).get("page")).toBeNull();
		});
	});
});
