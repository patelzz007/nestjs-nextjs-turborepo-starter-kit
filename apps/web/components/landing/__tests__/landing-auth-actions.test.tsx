// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import type { AuthUser } from "@workspace/client/lib/contexts/identity";
import type { OwnAvatarImage } from "@workspace/client/lib/contexts/identity/profile/use-own-avatar";
import type { AppShellProfileDropdownProps } from "@workspace/ui/components/app-shell-profile-dropdown";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { WebSessionTestProvider, type WebSessionState } from "@/contexts/identity/components/web-authorization-provider";
import { LandingAuthActions } from "@/components/landing/landing-auth-actions";
import { GUEST_SESSION_STATE, signedInSession } from "@/testing/session";
import { landingSectionPath, LANDING_SECTION_IDS, ROUTES } from "@/lib/routes";

/** The profile the auth facade returns in each test (`null` until a session is verified). */
let currentUser: AuthUser | null;

const { logout, push, dropdown } = vi.hoisted(() => ({
	logout: vi.fn<() => Promise<void>>(),
	push: vi.fn<(href: string) => void>(),
	dropdown: vi.fn<(props: AppShellProfileDropdownProps) => void>(),
}));

vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuthUser: (): AuthUser | null => currentUser,
	useAuthCommands: (): { readonly logout: () => Promise<void> } => ({ logout }),
}));

vi.mock("@workspace/client/lib/navigation/use-progress-router", () => ({ useProgressRouter: (): object => ({ push }) }));

vi.mock("@workspace/ui/components/shell-theme-toggle", () => ({
	ShellThemeToggle: (): null => null,
}));

/** The member's profile picture as the own-profile query returns it (`null`: initials). */
let currentAvatar: OwnAvatarImage | null;

vi.mock("@workspace/client/lib/contexts/identity/profile/use-own-avatar", () => ({
	useOwnAvatar: (): OwnAvatarImage | null => currentAvatar,
}));

vi.mock("@workspace/ui/components/app-shell-profile-dropdown", () => ({
	AppShellProfileDropdown: (props: AppShellProfileDropdownProps): React.JSX.Element => {
		dropdown(props);
		return (
			<button type="button" data-avatar={props.avatar?.url ?? "initials"}>
				{props.name}
			</button>
		);
	},
}));

const MEMBER: AuthUser = {
	id: "user-1",
	email: "ada@example.com",
	fullName: "Ada Member",
	isSuperAdmin: false,
	hasAdminAccess: false,
	isEmailVerified: true,
	sessionScope: "full",
	enrollmentReason: null,
	roles: [],
};

/** A member whose session the client has not verified yet: the server saw the cookie, the check has no verdict. */
const UNVERIFIED_MEMBER: WebSessionState = { ...GUEST_SESSION_STATE, isAuthenticated: true, isResolved: false };

function renderActions(session: WebSessionState): void {
	render(
		<WebSessionTestProvider session={session}>
			<LandingAuthActions />
		</WebSessionTestProvider>,
	);
}

beforeEach((): void => {
	currentUser = null;
	currentAvatar = null;
	logout.mockResolvedValue(undefined);
});

afterEach((): void => {
	cleanup();
	vi.clearAllMocks();
});

/** The props of the profile menu's latest render. */
function dropdownProps(): AppShellProfileDropdownProps {
	const [props] = dropdown.mock.lastCall ?? [];
	if (props === undefined) {
		throw new Error("the profile menu was not rendered");
	}
	return props;
}

describe("LandingAuthActions: the member's menu", () => {
	it("goes to the dashboard, the wallet and the landing's offers through the progress router", () => {
		currentUser = MEMBER;
		renderActions(signedInSession());

		const items = dropdownProps().menuItems ?? [];
		expect(items.map((item) => item.label)).toEqual(["Dashboard", "My rewards", "Browse offers"]);
		for (const item of items) {
			item.onClick();
		}

		expect(push.mock.calls).toEqual([[ROUTES.dashboard.browse], [ROUTES.dashboard.wallet], [landingSectionPath(LANDING_SECTION_IDS.rewards)]]);
	});

	it("signs the member out", () => {
		currentUser = MEMBER;
		renderActions(signedInSession());

		dropdownProps().onLogout();

		expect(logout).toHaveBeenCalledTimes(1);
	});
});

describe("LandingAuthActions", () => {
	it("offers Sign in to a guest", () => {
		renderActions(GUEST_SESSION_STATE);

		expect(screen.getByRole("link", { name: "Sign in" }).getAttribute("href")).toContain("/auth/login");
	});

	it("shows the member's profile menu once the session is verified", () => {
		currentUser = MEMBER;
		renderActions(signedInSession());

		expect(screen.getByRole("button", { name: "Ada Member" })).toBeDefined();
		expect(screen.queryByRole("link", { name: "Sign in" })).toBeNull();
	});

	it("shows the member's profile picture on the menu's trigger", () => {
		currentUser = MEMBER;
		currentAvatar = { url: "https://cdn.example.com/users/ada/avatar.webp", sources: [{ width: 128, url: "https://cdn.example.com/users/ada/thumbnail.webp" }] };
		renderActions(signedInSession());

		expect(screen.getByRole("button", { name: "Ada Member" }).getAttribute("data-avatar")).toBe("https://cdn.example.com/users/ada/avatar.webp");
	});

	it("never shows Sign in to a member whose session is not verified yet (check running, or the API unreachable)", () => {
		renderActions(UNVERIFIED_MEMBER);

		expect(screen.queryByRole("link", { name: "Sign in" })).toBeNull();
		expect(screen.queryByRole("button", { name: "Ada Member" })).toBeNull();
	});
});
