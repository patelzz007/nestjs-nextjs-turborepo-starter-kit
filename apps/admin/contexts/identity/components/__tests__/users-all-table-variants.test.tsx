// @vitest-environment jsdom
// The users table's rows and cards (users-all-table.test.tsx covers its URL state): roles, access level, the
// referrer and the referral's state, each as a desktop cell and a phone card; opening a user from the row menu; the
// two select filters in the URL; and the total in the title, the empty directory and a failed load.
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { ClientTestProviders } from "@workspace/client/testing/client-test-providers";
import { flushUrlUpdates } from "@workspace/client/testing/flush-url-updates";
import { listFilterKey } from "@workspace/client/lib/url-state/list-url-state";
import { ApiPaginatedMetaSchema, type AdminUserDetail, type ApiPaginatedMeta } from "@workspace/shared";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { UrlListPagingOptions } from "@/lib/data-table/use-url-list-paging";
import { ROUTES } from "@/lib/routes";

import UsersAllTable from "../users-all-table";

/** Only the user fields the table renders. */
type UserRow = Pick<AdminUserDetail, "id" | "fullName" | "email" | "roles" | "isSuperAdmin" | "hasAdminAccess" | "signupReferrer" | "signupReferralStatus">;

interface FilterHandler {
	current: ((filterKey: string, value: string | null) => void) | undefined;
}

const { push } = vi.hoisted(() => ({ push: vi.fn<(href: string) => void>() }));
const filterHandler: FilterHandler = { current: undefined };

let rows: readonly UserRow[] = [];
let isError = false;

function meta(total: number): ApiPaginatedMeta {
	return ApiPaginatedMetaSchema.parse({
		correlationId: "fixture",
		timestamp: 1_790_000_000_000,
		limit: 20,
		total,
		page: 1,
		totalPages: 1,
		nextCursor: null,
		hasNext: false,
		hasPrevious: false,
	});
}

function usersQuery(): object {
	return { data: isError ? undefined : { data: rows, meta: meta(rows.length) }, isLoading: false, isError, isFetching: false };
}

vi.mock("@workspace/client/lib/contexts/identity", () => ({ useAuth: (): object => ({ api: { auth: { adminUsers: { useQuery: usersQuery } } } }) }));
vi.mock("@workspace/client/lib/navigation/use-progress-router", () => ({ useProgressRouter: (): object => ({ push }) }));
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

function Nothing(): null {
	return null;
}

vi.mock("../referrer-picker", () => ({ ReferrerPicker: Nothing }));
vi.mock("@/contexts/saved-views", () => ({ SavedViewsMenu: Nothing }));

const ADMIN: UserRow = {
	id: "0193f2c4-0000-7000-8000-00000000d0d1",
	fullName: "Ada Admin",
	email: "ada@example.com",
	roles: [{ id: "0193f2c4-0000-7000-8000-00000000e0e1", name: "Support", description: null }],
	isSuperAdmin: true,
	hasAdminAccess: true,
	signupReferrer: { id: "0193f2c4-0000-7000-8000-00000000f0f1", fullName: "Grace Referrer" },
	signupReferralStatus: "redeemed",
};
const CUSTOMER: UserRow = {
	id: "0193f2c4-0000-7000-8000-00000000d0d2",
	fullName: "Carl Customer",
	email: "carl@example.com",
	roles: [],
	isSuperAdmin: false,
	hasAdminAccess: false,
	signupReferrer: null,
	signupReferralStatus: null,
};
const STAFF: UserRow = { ...CUSTOMER, id: "0193f2c4-0000-7000-8000-00000000d0d3", fullName: "Sam Staff", hasAdminAccess: true, signupReferralStatus: "not_redeemed" };

function renderTable(): void {
	render(<UsersAllTable />, { wrapper: ClientTestProviders });
}

beforeEach((): void => {
	window.history.replaceState(null, "", "/users");
	rows = [ADMIN, CUSTOMER, STAFF];
	isError = false;
});

afterEach((): void => {
	cleanup();
	vi.clearAllMocks();
	vi.unstubAllGlobals();
});

describe("UsersAllTable rows", () => {
	it("draws each user's roles, access, referrer and referral state, with the total in the title", () => {
		renderTable();

		expect(screen.getByText("3 users")).toBeTruthy();
		const admin = screen.getByRole("row", { name: /Ada Admin/u });
		expect(within(admin).getByText("Support")).toBeTruthy();
		expect(within(admin).getByText("Super")).toBeTruthy();
		expect(within(admin).getByText("Grace Referrer")).toBeTruthy();
		expect(within(screen.getByRole("row", { name: /Sam Staff/u })).getByText("Not redeemed")).toBeTruthy();
	});

	it("opens a user's access page from the row menu", () => {
		renderTable();

		// Carl is the second row; each row ends in its own menu.
		const carlsMenu = screen.getAllByRole("button", { name: "Open user row menu" }).at(rows.indexOf(CUSTOMER));
		if (carlsMenu === undefined) {
			throw new Error("Carl's row has no menu");
		}
		fireEvent.click(carlsMenu);
		fireEvent.click(screen.getByRole("menuitem", { name: /Manage access/u }));

		expect(push).toHaveBeenCalledWith(ROUTES.users.detail(CUSTOMER.id));
	});

	it("draws each user as a card at phone width", () => {
		vi.stubGlobal("matchMedia", (query: string): object => ({ matches: query.includes("max-width"), media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
		renderTable();

		expect(screen.getByText("Super admin")).toBeTruthy();
		expect(screen.getByText("Admin panel")).toBeTruthy();
		expect(screen.getByText("Standard")).toBeTruthy();
		expect(screen.getByText("Redeemed")).toBeTruthy();
	});

	it("says when there are no users, and when they could not load", () => {
		rows = [];
		renderTable();
		expect(screen.getByText("User directory")).toBeTruthy();
		cleanup();

		isError = true;
		renderTable();
		expect(screen.getByText("Could not load users. Clear search or sort and try again.")).toBeTruthy();
	});
});

describe("UsersAllTable clearing", () => {
	it("clears a search and every filter that hide every user in one press", async () => {
		window.history.replaceState(null, "", `/users?search=nobody&${listFilterKey("status")}=locked&${listFilterKey("referralStatus")}=redeemed`);
		rows = [];
		renderTable();

		fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
		await flushUrlUpdates();

		expect(window.location.search).toBe("");
	});
});

describe("UsersAllTable filters", () => {
	it("puts the account and referral status in the URL, and ignores other columns", async () => {
		renderTable();
		const choose = filterHandler.current;
		if (choose === undefined) {
			throw new Error("The table took no filter handler");
		}

		act((): void => {
			choose("status", "locked");
			choose("referralStatus", "redeemed");
			choose("email", "anything");
		});
		await flushUrlUpdates();
		let params = new URLSearchParams(window.location.search);
		expect([params.get(listFilterKey("status")), params.get(listFilterKey("referralStatus"))]).toEqual(["locked", "redeemed"]);

		act((): void => {
			choose("status", null);
			choose("referralStatus", null);
		});
		await flushUrlUpdates();
		params = new URLSearchParams(window.location.search);
		expect([params.get(listFilterKey("status")), params.get(listFilterKey("referralStatus"))]).toEqual([null, null]);
	});
});
