// @vitest-environment jsdom
// The authenticated shell: whose name the chrome shows (the fresh `/auth/me` answer, else the identity the server
// read from the session token, else a placeholder while it loads), and the one case it gives up — `/auth/me` failed
// with no identity to fall back to — where it offers to log out. The dashboard layout is a probe: it has its own suite.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ClientTestProviders } from "@workspace/client/testing/client-test-providers";
import type * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { SidebarUser } from "@/lib/navigation/sidebar";

import { DashboardShell } from "../dashboard-shell";

interface MeAnswer {
	readonly data: { readonly data: { readonly fullName: string; readonly email: string } } | undefined;
	readonly error: Error | null;
}

const { logout } = vi.hoisted(() => ({ logout: vi.fn<() => Promise<void>>() }));

let meAnswer: MeAnswer = { data: undefined, error: null };
/** The auth store's signed-in user, or `null` before it knows one. */
let storeUser: { readonly id: string } | null = { id: "0193f2c4-0000-7000-8000-00000000dd01" };

function authUser(): { readonly id: string } | null {
	return storeUser;
}

function meQuery(): MeAnswer {
	return meAnswer;
}

vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({ api: { auth: { me: { useQuery: meQuery } } }, logout }),
	useAuthUser: authUser,
}));
vi.mock("@workspace/client/lib/contexts/identity/profile/use-own-avatar", () => ({ useOwnAvatar: (): null => null }));
vi.mock("next/navigation", () => ({ usePathname: (): string => "/users" }));

function Nothing(): null {
	return null;
}

function LayoutProbe({ user, onLogout, children }: { readonly user: SidebarUser; readonly onLogout: () => void; readonly children: React.ReactNode }): React.JSX.Element {
	return (
		<div>
			<p>{`${user.name} <${user.email}>`}</p>
			<button type="button" onClick={onLogout}>
				Sign out
			</button>
			{children}
		</div>
	);
}

vi.mock("@workspace/client/lib/contexts/identity/session/session-check-notice", () => ({ SessionCheckNotice: Nothing }));
vi.mock("@/components/impersonation/impersonation-banner", () => ({ ImpersonationBanner: Nothing }));
vi.mock("@/components/layout/dashboard-layout", () => ({ DashboardLayout: LayoutProbe }));

function renderShell(initialUser?: SidebarUser | null): void {
	render(
		<DashboardShell initialUser={initialUser}>
			<p>page</p>
		</DashboardShell>,
		{ wrapper: ClientTestProviders },
	);
}

beforeEach((): void => {
	meAnswer = { data: undefined, error: null };
	storeUser = { id: "0193f2c4-0000-7000-8000-00000000dd01" };
	logout.mockResolvedValue(undefined);
});

afterEach((): void => {
	cleanup();
	vi.clearAllMocks();
});

describe("DashboardShell", () => {
	it("shows a placeholder identity while /auth/me loads, then the fresh one", () => {
		renderShell();
		expect(screen.getByText("Account <Loading profile…>")).toBeTruthy();
		expect(screen.getByText("page")).toBeTruthy();
		cleanup();

		meAnswer = { data: { data: { fullName: "Ada Admin", email: "ada@example.com" } }, error: null };
		renderShell({ name: "From the token", email: "token@example.com" });
		expect(screen.getByText("Ada Admin <ada@example.com>")).toBeTruthy();
	});

	it("draws the shell before the auth store knows who is signed in, with the server's identity", () => {
		storeUser = null;
		renderShell({ name: "From the token", email: "token@example.com" });

		expect(screen.getByText("From the token <token@example.com>")).toBeTruthy();
		expect(screen.getByText("page")).toBeTruthy();
	});

	it("keeps the server's identity when /auth/me fails, and logs out on request", () => {
		meAnswer = { data: undefined, error: new Error("API still booting") };
		renderShell({ name: "From the token", email: "token@example.com" });

		expect(screen.getByText("From the token <token@example.com>")).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
		expect(logout).toHaveBeenCalledOnce();
	});

	it("gives up only when /auth/me failed with no identity to fall back to, offering to log out", () => {
		meAnswer = { data: undefined, error: new Error("unauthorized") };
		renderShell();

		expect(screen.getByText("Failed to load dashboard")).toBeTruthy();
		expect(screen.queryByText("page")).toBeNull();
		fireEvent.click(screen.getByRole("button", { name: "Log out" }));
		expect(logout).toHaveBeenCalledOnce();
	});
});
