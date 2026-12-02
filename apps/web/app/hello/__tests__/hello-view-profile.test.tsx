// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { AuthUser } from "@workspace/client/lib/contexts/identity";
import { epochMs, UserResponseSchema, type Envelope, type UserResponse } from "@workspace/shared";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TEST_RESPONSE_META, testEnvelope } from "@/testing/envelope";

import HelloView from "../hello-view";

/** What `api.auth.me` / `api.auth.permissions` answer in a test. */
interface QueryState<T> {
	readonly data: T | undefined;
	readonly isLoading: boolean;
	readonly error: Error | null;
}

interface ViewState {
	me: QueryState<Envelope<UserResponse>>;
	permissions: QueryState<{ readonly data: { readonly permissions: readonly string[] } }>;
	storeUser: AuthUser | null;
}

const state = vi.hoisted((): ViewState => ({
	me: { data: undefined, isLoading: true, error: null },
	permissions: { data: undefined, isLoading: true, error: null },
	storeUser: null,
}));

vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({
		api: { auth: { me: { useQuery: (): ViewState["me"] => state.me }, permissions: { useQuery: (): ViewState["permissions"] => state.permissions } } },
	}),
	useAuthUser: (): AuthUser | null => state.storeUser,
	useIsServerRenderedSession: (): boolean => true,
}));

// The page's own panels have their own tests; here they only need to be there.
vi.mock("@/components/impersonation/impersonation-banner", () => ({ ImpersonationBanner: (): null => null }));
vi.mock("@/components/impersonation/impersonate-user-panel", () => ({ ImpersonateUserPanel: (): null => null }));
vi.mock("@/components/breadcrumb-trail", () => ({ BreadcrumbTrail: (): null => null }));
vi.mock("@/contexts/identity/components/logout-button", () => ({ LogoutButton: (): React.JSX.Element => <button type="button">Log out</button> }));

/** One role on the profile, as the API answers it. */
const OWNER_ROLE: UserResponse["roles"][number] = {
	id: "0193f2c4-0000-7000-8000-0000000000a1",
	name: "Owner",
	description: "Runs the shop",
};

function profile(overrides: Partial<UserResponse> = {}): Envelope<UserResponse> {
	return testEnvelope(
		UserResponseSchema.parse({
			id: "member-x",
			email: "ada@example.com",
			fullName: "Ada Lovelace",
			isActive: true,
			isSuperAdmin: false,
			isEmailVerified: true,
			twoFactorEnabled: false,
			hasAdminAccess: false,
			tokenVersion: 1,
			roles: [],
			createdAt: epochMs(0),
			updatedAt: epochMs(0),
			isDeleted: false,
			deletedAt: null,
			...overrides,
		}),
		TEST_RESPONSE_META,
	);
}

const STORE_USER: AuthUser = {
	id: "member-x",
	email: "ada@example.com",
	fullName: "Ada (cached)",
	isEmailVerified: false,
	isSuperAdmin: true,
	hasAdminAccess: true,
	sessionScope: "full",
	enrollmentReason: null,
	roles: [{ id: "role-1", name: "Support" }],
};

function renderView(): void {
	render(<HelloView initialEnvelope={profile()} />, { wrapper: UiKitTestProviders });
}

/** The details panel's rows, as `label: value`. */
function details(): string[] {
	fireEvent.click(screen.getByRole("button", { name: "Account Details" }));
	return [...document.querySelectorAll(".border-t .flex.justify-between")].map((row) => [...row.children].map((cell) => cell.textContent).join(": "));
}

beforeEach((): void => {
	state.me = { data: undefined, isLoading: true, error: null };
	state.permissions = { data: undefined, isLoading: true, error: null };
	state.storeUser = null;
});

afterEach((): void => {
	cleanup();
});

describe("HelloView: the loaded profile", () => {
	it("greets the person, shows their email and status, and lists their account details on demand", () => {
		state.me = { data: profile({ roles: [OWNER_ROLE] }), isLoading: false, error: null };
		state.permissions = { data: { data: { permissions: ["rewards:read", "rewards:write"] } }, isLoading: false, error: null };
		renderView();

		expect(screen.getByRole("heading", { name: "Welcome, Ada Lovelace" })).toBeTruthy();
		expect(screen.getByText("ada@example.com")).toBeTruthy();
		expect(screen.getByText("Email Verified")).toBeTruthy();
		expect(screen.getByText("Owner")).toBeTruthy();
		expect(screen.queryByText("Super Admin")).toBeNull();
		expect(details()).toEqual(["User ID: member-x", "Active: Yes", "Admin Access: No", expect.stringMatching(/^Created: /u), "Roles: Owner", "Permissions: 2"]);
	});

	it("says so plainly for an inactive member without roles, and hides the details again", () => {
		state.me = { data: profile({ isActive: false, isEmailVerified: false, hasAdminAccess: true }), isLoading: false, error: null };
		state.permissions = { data: undefined, isLoading: true, error: null };
		renderView();

		expect(screen.getByText("Email Not Verified")).toBeTruthy();
		expect(details()).toEqual(["User ID: member-x", "Active: No", "Admin Access: Yes", expect.stringMatching(/^Created: /u), "Roles: None"]);

		fireEvent.click(screen.getByRole("button", { name: "Account Details" }));
		expect(screen.queryByText("User ID")).toBeNull();
	});
});

describe("HelloView: before the profile arrives", () => {
	it("shows the signed-in user it already knows while the profile loads, without the fields only the profile has", () => {
		state.storeUser = STORE_USER;
		renderView();

		expect(screen.getByRole("heading", { name: "Welcome, Ada (cached)" })).toBeTruthy();
		expect(screen.getByText("Super Admin")).toBeTruthy();
		expect(screen.getByText("Support")).toBeTruthy();
		expect(details()).toEqual(["User ID: member-x", "Admin Access: Yes", "Roles: Support"]);
	});

	it("offers to sign in again when the profile failed and nothing is known", () => {
		state.me = { data: undefined, isLoading: false, error: new Error("401") };
		renderView();

		expect(screen.getByText("Failed to load profile")).toBeTruthy();
		expect(screen.getByRole("button", { name: "Log out" })).toBeTruthy();
	});

	it("still shows what it knows when the profile failed but the user is cached", () => {
		state.me = { data: undefined, isLoading: false, error: new Error("network") };
		state.storeUser = STORE_USER;
		renderView();

		expect(screen.queryByText("Failed to load profile")).toBeNull();
		expect(screen.getByRole("heading", { name: "Welcome, Ada (cached)" })).toBeTruthy();
	});

	it("greets a stranger generically and keeps a skeleton for the email when nothing loaded and nothing failed", () => {
		state.me = { data: undefined, isLoading: false, error: null };
		renderView();

		expect(screen.getByRole("heading", { name: "Welcome, User" })).toBeTruthy();
		expect(screen.getByText("Email Not Verified")).toBeTruthy();
		expect(screen.getByRole("status")).toBeTruthy();
		expect(details()).toEqual([]);
	});
});
