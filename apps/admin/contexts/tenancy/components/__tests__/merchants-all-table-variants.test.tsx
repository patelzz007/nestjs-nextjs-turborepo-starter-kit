// @vitest-environment jsdom
// The merchants table's rows and actions (merchants-all-table.test.tsx covers its URL state): each merchant as a
// row and as a phone card; reviewing (or, without APPROVE, viewing) its KYB; a super admin impersonating its owner
// (never an ownerless merchant); the KYB and status filters in the URL; the total in the title; a failed load.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { SessionAbilityProvider } from "@workspace/client/lib/contexts/authorization";
import { ClientTestProviders } from "@workspace/client/testing/client-test-providers";
import { flushUrlUpdates } from "@workspace/client/testing/flush-url-updates";
import { listFilterKey } from "@workspace/client/lib/url-state/list-url-state";
import { ApiPaginatedMetaSchema, MerchantTenantResponseSchema, PERMISSION, type CapabilitySlug, type MerchantTenantResponse } from "@workspace/shared";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { UrlListPagingOptions } from "@/lib/data-table/use-url-list-paging";
import { ROUTES } from "@/lib/routes";

import MerchantsAllTable from "../merchants-all-table";

interface FilterHandler {
	current: ((filterKey: string, value: string | null) => void) | undefined;
}

const { push, refresh, requestStart } = vi.hoisted(() => ({
	push: vi.fn<(href: string) => void>(),
	refresh: vi.fn<() => void>(),
	requestStart: vi.fn<(input: { readonly userId: string; readonly label: string }) => void>(),
}));
const filterHandler: FilterHandler = { current: undefined };

let rows: readonly MerchantTenantResponse[] = [];
let isError = false;
let isSuperAdmin = false;
let grants: readonly CapabilitySlug[] = [];

function merchantsQuery(): object {
	return {
		data: isError
			? undefined
			: {
					data: rows,
					meta: ApiPaginatedMetaSchema.parse({
						correlationId: "fixture",
						timestamp: 0,
						limit: 20,
						total: rows.length,
						page: 1,
						totalPages: 1,
						nextCursor: null,
						hasNext: false,
						hasPrevious: false,
					}),
				},
		isLoading: false,
		isError,
		isFetching: false,
	};
}

/** The impersonation hook: records a start, and reports an identity change at once (as a finished switch does). */
function impersonation({ onIdentityChanged }: { readonly onIdentityChanged: () => void }): object {
	return {
		requestStart: (input: { readonly userId: string; readonly label: string }): void => {
			requestStart(input);
			onIdentityChanged();
		},
		stop: vi.fn(),
		isPending: false,
		confirmDialog: null,
	};
}

vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useImpersonation: impersonation,
	useAuth: (): object => ({ api: { rewardsAdmin: { listTenants: { useQuery: merchantsQuery } } } }),
}));
vi.mock("@workspace/client/lib/navigation/use-progress-router", () => ({ useProgressRouter: (): object => ({ push, refresh }) }));
vi.mock("@/lib/session/super-admin", () => ({ useCanStartImpersonation: (): boolean => isSuperAdmin }));
vi.mock("@/lib/data-table/use-url-list-paging", async (importOriginal) => {
	const actual = await importOriginal<typeof import("@/lib/data-table/use-url-list-paging")>();
	return {
		...actual,
		useUrlListPaging: <TData extends object, TField extends string>(
			options: UrlListPagingOptions<TData, TField>,
		): ReturnType<typeof actual.useUrlListPaging<TData, TField>> => {
			filterHandler.current = options.onFilterChange;
			return actual.useUrlListPaging(options);
		},
	};
});

function merchant(index: number, fields: Partial<MerchantTenantResponse> = {}): MerchantTenantResponse {
	return MerchantTenantResponseSchema.parse({
		id: `0193f2c4-0000-7000-8000-00000000bb${String(index).padStart(2, "0")}`,
		businessName: `Merchant ${String(index)}`,
		legalName: null,
		category: "Cafe",
		addressText: null,
		city: "KUALA_LUMPUR",
		kybStatus: "PENDING",
		status: "ONBOARDING",
		contactEmail: `hello${String(index)}@example.com`,
		contactPhone: null,
		ownerUserId: `0193f2c4-0000-7000-8000-00000000cc${String(index).padStart(2, "0")}`,
		createdAt: 0,
		updatedAt: 0,
		isDeleted: false,
		deletedAt: null,
		...fields,
	});
}

const OWNED = merchant(1, { businessName: "Sunrise Cafe" });
const OWNERLESS = merchant(2, { businessName: "Night Market", ownerUserId: null });

function renderTable(): void {
	render(
		<QueryClientProvider client={new QueryClient()}>
			<ClientTestProviders>
				<SessionAbilityProvider capabilities={grants} namespace="platform">
					<MerchantsAllTable />
				</SessionAbilityProvider>
			</ClientTestProviders>
		</QueryClientProvider>,
	);
}

function openRowMenu(row: number): void {
	const menu = screen.getAllByRole("button", { name: "Open merchant row menu" }).at(row);
	if (menu === undefined) {
		throw new Error(`No row ${String(row)}`);
	}
	fireEvent.click(menu);
}

beforeEach((): void => {
	window.history.replaceState(null, "", "/merchants");
	rows = [OWNED, OWNERLESS];
	isError = false;
	isSuperAdmin = false;
	grants = [PERMISSION.MERCHANT_ORG.LIST, PERMISSION.MERCHANT_ORG.APPROVE];
});

afterEach((): void => {
	cleanup();
	vi.clearAllMocks();
	vi.unstubAllGlobals();
});

describe("MerchantsAllTable rows", () => {
	it("counts the merchants in the title and reviews one's KYB from its row", () => {
		renderTable();

		expect(screen.getByText("2 merchants")).toBeTruthy();
		openRowMenu(0);
		fireEvent.click(screen.getByRole("menuitem", { name: /Review KYB/u }));

		expect(push).toHaveBeenCalledWith(ROUTES.merchants.verificationFor(OWNED.id));
	});

	it("offers only View KYB without APPROVE", () => {
		grants = [PERMISSION.MERCHANT_ORG.LIST];
		renderTable();

		openRowMenu(0);

		expect(screen.getByRole("menuitem", { name: /View KYB/u })).toBeTruthy();
		expect(screen.queryByRole("menuitem", { name: /Impersonate owner/u })).toBeNull();
	});

	it("lets a super admin impersonate a merchant's owner, and refreshes the page as the identity changes", () => {
		isSuperAdmin = true;
		renderTable();

		openRowMenu(0);
		fireEvent.click(screen.getByRole("menuitem", { name: /Impersonate owner/u }));
		openRowMenu(1);
		fireEvent.click(screen.getByRole("menuitem", { name: /Impersonate owner/u }));

		// The ownerless merchant has nobody to become.
		expect(requestStart.mock.calls).toEqual([[{ userId: OWNED.ownerUserId, label: "the owner of Sunrise Cafe" }]]);
		expect(refresh).toHaveBeenCalledOnce();
	});

	it("draws each merchant as a card at phone width", () => {
		vi.stubGlobal("matchMedia", (query: string): object => ({ matches: query.includes("max-width"), media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
		renderTable();

		expect(screen.getByText("hello1@example.com")).toBeTruthy();
		expect(screen.getAllByText("ONBOARDING").length).toBeGreaterThan(0);
	});

	it("says when there are no merchants, and when they could not load", () => {
		rows = [];
		renderTable();
		expect(screen.getByText("Merchant tenants")).toBeTruthy();
		cleanup();

		isError = true;
		renderTable();
		expect(screen.getByText("Could not load merchants. Clear search and try again.")).toBeTruthy();
	});
});

describe("MerchantsAllTable filters", () => {
	it("puts the KYB and merchant status in the URL, one at a time, and clears them back to all", async () => {
		renderTable();
		const choose = filterHandler.current;
		if (choose === undefined) {
			throw new Error("The table took no filter handler");
		}

		for (const [column, value] of [
			["kybStatus", "APPROVED"],
			["status", "ACTIVE"],
			["city", "MELAKA"],
		]) {
			act((): void => {
				choose(column ?? "", value ?? null);
			});
			await flushUrlUpdates();
		}
		let params = new URLSearchParams(window.location.search);
		expect([params.get(listFilterKey("kybStatus")), params.get(listFilterKey("status"))]).toEqual(["APPROVED", "ACTIVE"]);

		for (const column of ["kybStatus", "status"]) {
			act((): void => {
				choose(column, null);
			});
			await flushUrlUpdates();
		}
		params = new URLSearchParams(window.location.search);
		expect([params.get(listFilterKey("kybStatus")), params.get(listFilterKey("status"))]).toEqual([null, null]);
	});

	it("clears a search and the filters that hide every merchant in one press", async () => {
		window.history.replaceState(null, "", `/merchants?search=nobody&${listFilterKey("kybStatus")}=APPROVED`);
		rows = [];
		renderTable();

		fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
		await flushUrlUpdates();

		const params = new URLSearchParams(window.location.search);
		expect([params.get("search"), params.get(listFilterKey("kybStatus"))]).toEqual([null, null]);
	});
});
