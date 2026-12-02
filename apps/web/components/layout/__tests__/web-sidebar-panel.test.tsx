// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { AuthUser } from "@workspace/client/lib/contexts/identity";
import { Wallet } from "lucide-react";
import type { OwnAvatarImage } from "@workspace/client/lib/contexts/identity/profile/use-own-avatar";
import { SidebarStoreProvider } from "@workspace/client/lib/features/sidebar/facade";
import type { BreadcrumbStatus } from "@workspace/ui/components/breadcrumb-context";
import { PANEL_SIDEBAR_SEARCH_DEBOUNCE_MS } from "@workspace/ui/components/panel-sidebar-search";
import { SidebarProvider } from "@workspace/ui/components/sidebar";
import { UI_KIT_LABELS_EN } from "@workspace/ui/lib/labels/en";
import type { AppShellProfileMenuItem } from "@workspace/ui/components/app-shell-profile-dropdown";
import { createNoopSidebarStorage } from "@workspace/ui/lib/sidebar/storage";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { WebSidebarPanel } from "@/components/layout/web-sidebar-panel";
import type { WebSessionState } from "@/contexts/identity/components/web-authorization-provider";
import { WEB_SIDEBAR_STORAGE_KEY } from "@/lib/navigation/sidebar-menu";
import { ROUTES } from "@/lib/routes";
import { GUEST_SESSION_STATE, signedInSession } from "@/testing/session";

/** What this app hands the shared account row. */
interface AccountProps {
	readonly name: string;
	readonly email?: string | undefined;
	readonly avatar?: OwnAvatarImage | null | undefined;
	readonly onLogout: () => void;
	readonly menuItems?: readonly AppShellProfileMenuItem[] | undefined;
	readonly status?: React.ReactNode;
}

interface PanelState {
	pathname: string;
	user: AuthUser | null;
	session: WebSessionState;
	pinnedUrls: readonly string[];
	canAccess: (href: string) => boolean;
	breadcrumb: BreadcrumbStatus;
}

const state = vi.hoisted((): PanelState => ({
	pathname: "/dashboard",
	user: null,
	session: { isAuthenticated: false, isResolved: true, capabilities: [], session: undefined },
	pinnedUrls: [],
	canAccess: (): boolean => true,
	breadcrumb: { kind: "loading" },
}));

const { logout, push, account } = vi.hoisted(() => ({
	logout: vi.fn<() => Promise<void>>(),
	push: vi.fn<(href: string) => void>(),
	account: vi.fn<(props: AccountProps) => void>(),
}));

const AVATAR: OwnAvatarImage = { url: "https://cdn.example.com/ada.png", sources: [] };

vi.mock("next/navigation", () => ({ usePathname: (): string => state.pathname }));
// The shipped menu's only branch is disabled; a menu with an open branch shows the panel's toggle wiring.
vi.mock("@/lib/navigation/sidebar-menu", async (importOriginal) => {
	const actual = await importOriginal<typeof import("@/lib/navigation/sidebar-menu")>();
	return {
		...actual,
		USER_SIDEBAR_MENU: actual.compileMenu({
			header: { title: "Rewardly", subtitle: "My Rewards" },
			sections: [
				{
					title: "Rewards",
					labelKey: "rewards",
					items: [
						{ title: "Browse Rewards", labelKey: "rewards.browse-rewards", url: "/dashboard", icon: "Search" },
						{
							title: "Points",
							labelKey: "earn-more.points",
							url: "/dashboard/points",
							icon: "Award",
							children: [{ title: "Balance", labelKey: "earn-more.points.balance", url: "/dashboard/points/balance", icon: "Wallet" }],
						},
						{ title: "My Wallet", labelKey: "wallet.my-wallet", url: "/dashboard/wallet", icon: "NoSuchIcon" },
					],
				},
			],
			bottomItems: [{ title: "Account", labelKey: "bottom.account", url: "/dashboard/account", icon: "UserCog" }],
		}),
	};
});
vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({ user: state.user, logout }),
}));
vi.mock("@workspace/client/lib/contexts/identity/profile/use-own-avatar", () => ({
	useOwnAvatar: (): OwnAvatarImage | null => (state.user === null ? null : AVATAR),
}));
vi.mock("@workspace/client/lib/navigation/use-progress-router", () => ({ useProgressRouter: (): object => ({ push }) }));
vi.mock("@/contexts/identity/components/web-authorization-provider", () => ({ useWebSession: (): WebSessionState => state.session }));
vi.mock("@/contexts/identity/components/route-access-guard", () => ({
	useWebRouteSession: (): object => ({ isAuthenticated: state.session.isAuthenticated, isGranted: (): boolean => false, enabledFeatureFlags: [] }),
	useCanAccessWebPath: (): ((href: string) => boolean) => state.canAccess,
}));
vi.mock("@/components/breadcrumb-provider", () => ({ useWebBreadcrumb: (): { readonly status: BreadcrumbStatus } => ({ status: state.breadcrumb }) }));
vi.mock("@workspace/client/lib/features/command-palette/facade", () => ({ useCommandPalettePinnedUrls: (): readonly string[] => state.pinnedUrls }));
// The impersonation panel and the connection status have their own tests; here they only need a place.
vi.mock("@/components/impersonation/impersonate-user-panel", () => ({ ImpersonateUserPanel: (): React.JSX.Element => <p>impersonate panel</p> }));
vi.mock("@workspace/client/lib/features/network-quality/network-quality-status", () => ({ NetworkQualityStatus: (): React.JSX.Element => <span>network status</span> }));
// The shared account row is specified in @workspace/ui; here only what this app hands it is under test.
vi.mock("@workspace/ui/components/app-shell-sidebar-account", () => ({
	AppShellSidebarAccount: (props: AccountProps): React.JSX.Element => {
		account(props);
		return (
			<div>
				account {props.name}
				{props.status}
			</div>
		);
	},
}));

const ADA: AuthUser = {
	id: "member-x",
	email: "ada@example.com",
	fullName: "Ada Lovelace",
	isEmailVerified: true,
	isSuperAdmin: false,
	hasAdminAccess: false,
	sessionScope: "full",
	enrollmentReason: null,
	roles: [],
};

function renderPanel(userName: string | null): void {
	render(
		<SidebarStoreProvider storageKey={WEB_SIDEBAR_STORAGE_KEY} devtoolsName="Sidebar · test">
			<SidebarProvider storage={createNoopSidebarStorage()}>
				<WebSidebarPanel userName={userName} />
			</SidebarProvider>
		</SidebarStoreProvider>,
		{ wrapper: UiKitTestProviders },
	);
}

/** The props of the account row's latest render. */
function accountProps(): AccountProps {
	const [props] = account.mock.lastCall ?? [];
	if (props === undefined) {
		throw new Error("the account row was not rendered");
	}
	return props;
}

/** Runs the profile-menu entry with this label, as a click in the shared menu would. */
function chooseMenuItem(label: string): void {
	const item = accountProps().menuItems?.find((entry) => entry.label === label);
	if (item === undefined) {
		throw new Error(`no profile menu item "${label}"`);
	}
	act(() => {
		item.onClick();
	});
}

function stayOnPage(event: MouseEvent): void {
	event.preventDefault();
}

/** Types into the sidebar search and lets its debounce commit the text. */
function searchFor(text: string): void {
	vi.useFakeTimers();
	try {
		fireEvent.change(screen.getByLabelText(UI_KIT_LABELS_EN.panelSidebarNav.searchAriaLabel), { target: { value: text } });
		act(() => {
			vi.advanceTimersByTime(PANEL_SIDEBAR_SEARCH_DEBOUNCE_MS);
		});
	} finally {
		vi.useRealTimers();
	}
}

/** The sidebar's route announcer (the polite live region that names the page). */
function announcer(): Element {
	const region = document.querySelector(".sr-only[aria-live='polite'][aria-atomic='true']");
	if (region === null) {
		throw new Error("no route announcer");
	}
	return region;
}

function menuLabels(): readonly (string | undefined)[] {
	return (accountProps().menuItems ?? []).map((entry) => entry.label);
}

beforeEach((): void => {
	localStorage.clear();
	state.pathname = "/dashboard";
	state.user = null;
	state.session = GUEST_SESSION_STATE;
	state.pinnedUrls = [];
	state.canAccess = (): boolean => true;
	state.breadcrumb = { kind: "loading" };
	logout.mockResolvedValue(undefined);
});

afterEach((): void => {
	cleanup();
	vi.clearAllMocks();
});

describe("WebSidebarPanel: the menu", () => {
	it("shows the app's brand, its sections and its bottom links, marking the page on screen", () => {
		renderPanel(null);

		expect(screen.getByText("Rewardly")).toBeTruthy();
		expect(screen.getByText("My Rewards")).toBeTruthy();
		const browse = screen.getByRole("link", { name: "Browse Rewards" });
		expect(browse.getAttribute("href")).toBe("/dashboard");
		expect(browse.getAttribute("aria-current")).toBe("page");
		expect(screen.getByRole("link", { name: "Account" }).getAttribute("href")).toBe(ROUTES.dashboard.account);
		expect(screen.getByText("impersonate panel")).toBeTruthy();
	});

	it("lists a pinned page the session may open, and leaves out one it may not", () => {
		state.pinnedUrls = [ROUTES.dashboard.wallet, ROUTES.dashboard.account];
		state.canAccess = (href: string): boolean => href !== ROUTES.dashboard.account;
		renderPanel(null);

		// The pinned row uses the palette's titles ("My wallet"); the menu keeps its own ("My Wallet").
		expect(screen.getByText(UI_KIT_LABELS_EN.panelSidebarNav.pinnedSectionTitle)).toBeTruthy();
		expect(screen.getByRole("link", { name: "My wallet" }).getAttribute("href")).toBe(ROUTES.dashboard.wallet);
		expect(screen.getAllByRole("link", { name: "Account" })).toHaveLength(1);
	});

	it("shows no pinned row when nothing pinned is reachable", () => {
		state.pinnedUrls = [ROUTES.dashboard.account];
		state.canAccess = (): boolean => false;
		renderPanel(null);

		expect(screen.queryByText(UI_KIT_LABELS_EN.panelSidebarNav.pinnedSectionTitle)).toBeNull();
	});

	it("opens and closes a branch by hand from its toggle", () => {
		renderPanel(null);
		const points = screen.getByRole("button", { name: "Points" });
		expect(points.getAttribute("aria-expanded")).toBe("false");

		fireEvent.click(points);
		expect(points.getAttribute("aria-expanded")).toBe("true");
		expect(screen.getByRole("link", { name: "Balance" }).getAttribute("href")).toBe("/dashboard/points/balance");

		fireEvent.click(points);
		expect(points.getAttribute("aria-expanded")).toBe("false");
	});

	it("keeps a branch opened by hand open while a link followed from it loads", () => {
		renderPanel(null);
		fireEvent.click(screen.getByRole("button", { name: "Points" }));
		// jsdom cannot load another document; the panel's reaction to the click is what is under test.
		const balance = screen.getByRole("link", { name: "Balance" });
		balance.addEventListener("click", stayOnPage);

		fireEvent.click(balance);

		expect(screen.getByRole("button", { name: "Points" }).getAttribute("aria-expanded")).toBe("true");
	});

	it("opens the branch of the page on screen by itself", () => {
		state.pathname = "/dashboard/points/balance";
		renderPanel(null);

		expect(screen.getByRole("button", { name: "Points" }).getAttribute("aria-expanded")).toBe("true");
		expect(screen.getByRole("link", { name: "Balance" }).getAttribute("aria-current")).toBe("page");
	});

	it("draws an alert icon for an icon name the app does not know, so the typo shows", () => {
		renderPanel(null);

		const wallet = screen.getByRole("link", { name: "My Wallet" });
		expect(wallet.querySelector("svg")?.getAttribute("class")).toContain("lucide-circle-alert");
	});

	it("narrows the menu to what the search matches", () => {
		renderPanel(null);
		searchFor("wallet");

		expect(screen.getByRole("link", { name: "My Wallet" })).toBeTruthy();
		expect(screen.queryByRole("link", { name: "Browse Rewards" })).toBeNull();
	});

	it("says so when the search matches no page", () => {
		renderPanel(null);
		searchFor("zzz-no-such-page");

		expect(screen.getByText(UI_KIT_LABELS_EN.panelSidebarNav.noResultsTitle)).toBeTruthy();
	});

	it("announces the page from the breadcrumb once it is ready", () => {
		state.breadcrumb = { kind: "ready", items: [{ label: "Wallet", href: ROUTES.dashboard.wallet, icon: Wallet }] };
		renderPanel(null);

		expect(announcer().textContent).toContain("Wallet");
	});

	it("announces nothing while the breadcrumb is still loading", () => {
		renderPanel(null);

		expect(announcer().textContent).toBe("");
	});
});

describe("WebSidebarPanel: the account footer", () => {
	it("invites a visitor nobody knows to browse as a guest, with the theme toggle beside it", () => {
		renderPanel(null);

		expect(screen.getByText("Browse as guest")).toBeTruthy();
		expect(screen.getByRole("button", { name: /theme/iu })).toBeTruthy();
		expect(account).not.toHaveBeenCalled();
	});

	it("shows the signed-in member with their email, picture and connection status", () => {
		state.user = ADA;
		state.session = signedInSession();
		renderPanel("Server Name");

		expect(screen.getByText("account Ada Lovelace")).toBeTruthy();
		expect(screen.getByText("network status")).toBeTruthy();
		expect(accountProps()).toMatchObject({ name: "Ada Lovelace", email: "ada@example.com", avatar: AVATAR });
		expect(screen.queryByText("Browse as guest")).toBeNull();
	});

	it("uses the name the server saw while the client does not know the member yet", () => {
		renderPanel("Server Name");

		expect(accountProps()).toMatchObject({ name: "Server Name", email: undefined, avatar: null });
		expect(menuLabels()).toEqual(["Browse rewards", "My rewards"]);
	});

	it("signs the member out from the account row", () => {
		state.user = ADA;
		state.session = signedInSession();
		renderPanel(null);

		act(() => {
			accountProps().onLogout();
		});

		expect(logout).toHaveBeenCalledTimes(1);
	});

	it("goes to each profile menu page through the progress router, with account settings only for a session", () => {
		state.user = ADA;
		state.session = signedInSession();
		renderPanel(null);

		expect(menuLabels()).toEqual(expect.arrayContaining(["Browse rewards", "My rewards", "Account settings"]));
		chooseMenuItem("Browse rewards");
		chooseMenuItem("My rewards");
		chooseMenuItem("Account settings");

		expect(push.mock.calls).toEqual([[ROUTES.dashboard.browse], [ROUTES.dashboard.wallet], [ROUTES.dashboard.account]]);
	});
});
