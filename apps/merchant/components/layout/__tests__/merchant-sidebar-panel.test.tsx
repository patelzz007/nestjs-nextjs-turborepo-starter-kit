// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { SidebarStoreProvider } from "@workspace/client/lib/features/sidebar/facade";
import type { CapabilitySlug, EnrollmentReason, TenantRewardMembershipResponse } from "@workspace/shared";
import type { AppShellProfileMenuItem } from "@workspace/ui/components/app-shell-profile-dropdown";
import type { BreadcrumbStatus } from "@workspace/ui/components/breadcrumb-context";
import { SidebarProvider } from "@workspace/ui/components/sidebar";
import { UI_KIT_LABELS_EN } from "@workspace/ui/lib/labels/en";
import { createNoopSidebarStorage } from "@workspace/ui/lib/sidebar/storage";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { Wallet } from "lucide-react";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MerchantSidebarPanel } from "@/components/layout/merchant-sidebar-panel";
import type { MerchantEnrollmentLock } from "@/contexts/identity/lib/enrollment";
import { MERCHANT_SIDEBAR_STORAGE_KEY } from "@/lib/navigation/sidebar-menu";
import type { MerchantSessionProfile } from "@/lib/session/profile";
import { membershipFixture, TEST_ORG_SLUG } from "@/testing/authorization";

/** What this app hands the shared account row. */
interface AccountProps {
	readonly name: string;
	readonly email?: string | undefined;
	readonly onLogout: () => void;
	readonly menuItems?: readonly AppShellProfileMenuItem[] | undefined;
}

interface PanelState {
	pathname: string;
	profile: MerchantSessionProfile;
	lock: MerchantEnrollmentLock;
	capabilities: readonly CapabilitySlug[];
	can: boolean;
	membership: TenantRewardMembershipResponse | undefined;
	pinnedUrls: readonly string[];
	breadcrumb: BreadcrumbStatus;
}

const UNLOCKED: MerchantEnrollmentLock = { isLocked: false, enrollmentReason: null, disabledTooltip: "" };

const state = vi.hoisted((): PanelState => ({
	pathname: "/t/acme-coffee/dashboard",
	profile: { fullName: "Guest", email: "", isLoading: false },
	lock: { isLocked: false, enrollmentReason: null, disabledTooltip: "" },
	capabilities: [],
	can: true,
	membership: undefined,
	pinnedUrls: [],
	breadcrumb: { kind: "loading" },
}));

const { account, logout, push } = vi.hoisted(() => ({
	account: vi.fn<(props: AccountProps) => void>(),
	logout: vi.fn<() => Promise<void>>(),
	push: vi.fn<(href: string) => void>(),
}));

vi.mock("next/navigation", () => ({ usePathname: (): string => state.pathname }));
vi.mock("@/lib/session/profile", () => ({ useMerchantSessionProfile: (): MerchantSessionProfile => state.profile }));
vi.mock("@/contexts/identity/lib/enrollment", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/contexts/identity/lib/enrollment")>()),
	useMerchantEnrollmentLock: (): MerchantEnrollmentLock => state.lock,
}));
vi.mock("@workspace/client/lib/contexts/authorization", () => ({ useAbility: (): object => ({ can: (): boolean => state.can }) }));
vi.mock("@workspace/client/lib/contexts/feature-flags", () => ({ useEnabledFeatureFlags: (): readonly string[] => [] }));
vi.mock("@/contexts/tenancy/components/access/merchant-authorization-provider", () => ({
	useMerchantAuthorizationStatus: (): object => ({ isLoading: false, capabilities: state.capabilities }),
}));
vi.mock("@/components/common/merchant-breadcrumb", () => ({ useMerchantBreadcrumb: (): object => ({ status: state.breadcrumb }) }));
vi.mock("@/features/tenant-context/facade", () => ({ useActiveMembership: (): object => ({ membership: state.membership }) }));
vi.mock("@workspace/client/lib/features/command-palette/facade", () => ({ useCommandPalettePinnedUrls: (): readonly string[] => state.pinnedUrls }));
vi.mock("@workspace/client/lib/contexts/identity/profile/use-own-avatar", () => ({ useOwnAvatar: (): null => null }));
vi.mock("@/lib/session/use-merchant-logout", () => ({ useMerchantLogout: (): (() => Promise<void>) => logout }));
vi.mock("@workspace/client/lib/navigation/use-progress-router", () => ({ useProgressRouter: (): object => ({ push }) }));
vi.mock("@/contexts/tenancy/lib/tenant/use-tenant-path", () => ({ useTenantPath: (path: string): string => `/t/${TEST_ORG_SLUG}${path}` }));
// The switcher, the impersonation panel and the connection status have their own suites.
vi.mock("@/components/layout/merchant-context-switcher", () => ({ MerchantContextSwitcher: (): React.JSX.Element => <p>store switcher</p> }));
vi.mock("@/components/impersonation/impersonate-user-panel", () => ({ ImpersonateUserPanel: (): null => null }));
vi.mock("@workspace/client/lib/features/network-quality/network-quality-status", () => ({ NetworkQualityStatus: (): null => null }));
vi.mock("@workspace/ui/components/app-shell-sidebar-account", () => ({
	AppShellSidebarAccount: (props: AccountProps): React.JSX.Element => {
		account(props);
		return <p>account {props.name}</p>;
	},
}));
// A small menu with an open branch, an account link and an unknown icon, so the panel's own wiring shows.
vi.mock("@/lib/navigation/sidebar-menu", async (importOriginal) => {
	const actual = await importOriginal<typeof import("@/lib/navigation/sidebar-menu")>();
	return {
		...actual,
		MERCHANT_SIDEBAR_MENU: actual.compileMenu({
			header: { title: "Merchant", subtitle: "Portal" },
			sections: [
				{
					title: "Store",
					labelKey: "store",
					items: [
						{ title: "Dashboard", labelKey: "store.dashboard", url: "/dashboard", icon: "LayoutDashboard", authorization: { permissions: ["merchant:view_dashboard"] } },
						{
							title: "Rewards",
							labelKey: "store.rewards",
							url: "/rewards",
							icon: "NoSuchIcon",
							authorization: { permissions: ["merchant:view_dashboard"] },
							children: [
								{ title: "New reward", labelKey: "store.rewards.new", url: "/rewards/new", icon: "Plus", authorization: { permissions: ["merchant:view_dashboard"] } },
							],
						},
					],
				},
			],
			bottomItems: [{ title: "Account", labelKey: "bottom.account", url: "/account", icon: "UserCog" }],
		}),
	};
});

function renderPanel(initialUser: { readonly name: string; readonly email: string } | null = null): void {
	render(
		<SidebarStoreProvider storageKey={MERCHANT_SIDEBAR_STORAGE_KEY} devtoolsName="Sidebar · test">
			<SidebarProvider storage={createNoopSidebarStorage()}>
				<MerchantSidebarPanel memberships={[]} hasMoreStores={false} tenantSlug={TEST_ORG_SLUG} onStoreChange={vi.fn<(slug: string) => void>()} initialUser={initialUser} />
			</SidebarProvider>
		</SidebarStoreProvider>,
		{ wrapper: UiKitTestProviders },
	);
}

function accountProps(): AccountProps {
	const [props] = account.mock.lastCall ?? [];
	if (props === undefined) {
		throw new Error("the account row was not rendered");
	}
	return props;
}

function menuLabels(): readonly string[] {
	return (accountProps().menuItems ?? []).map((item) => item.label);
}

beforeEach((): void => {
	localStorage.clear();
	state.pathname = `/t/${TEST_ORG_SLUG}/dashboard`;
	state.profile = { fullName: "Ada Owner", email: "ada@example.com", isLoading: false };
	state.lock = UNLOCKED;
	state.capabilities = ["merchant:view_dashboard"];
	state.can = true;
	state.membership = membershipFixture("OWNER");
	state.pinnedUrls = [];
	state.breadcrumb = { kind: "loading" };
	logout.mockResolvedValue(undefined);
});

afterEach((): void => {
	cleanup();
	vi.clearAllMocks();
});

describe("MerchantSidebarPanel: the menu", () => {
	it("links each page under the store's own path and marks the page on screen", () => {
		renderPanel();

		const dashboard = screen.getByRole("link", { name: "Dashboard" });
		expect(dashboard.getAttribute("href")).toBe(`/t/${TEST_ORG_SLUG}/dashboard`);
		expect(dashboard.getAttribute("aria-current")).toBe("page");
		expect(screen.getByRole("link", { name: "Account" }).getAttribute("href")).toBe(`/t/${TEST_ORG_SLUG}/account`);
		expect(screen.getByText("store switcher")).toBeTruthy();
	});

	it("opens and closes a branch, and draws an alert for an icon the app does not know", () => {
		renderPanel();
		const rewards = screen.getByRole("button", { name: "Rewards" });
		expect(rewards.querySelector("svg")?.getAttribute("class")).toContain("lucide-circle-alert");

		fireEvent.click(rewards);
		const newReward = screen.getByRole("link", { name: "New reward" });
		expect(newReward.getAttribute("href")).toBe(`/t/${TEST_ORG_SLUG}/rewards/new`);
		newReward.addEventListener("click", (event: MouseEvent): void => {
			event.preventDefault();
		});
		fireEvent.click(newReward);
		expect(rewards.getAttribute("aria-expanded")).toBe("true");

		fireEvent.click(rewards);
		expect(rewards.getAttribute("aria-expanded")).toBe("false");
	});

	it("lists the pinned pages the member may open", () => {
		state.pinnedUrls = ["/dashboard"];
		renderPanel();

		expect(screen.getByText(UI_KIT_LABELS_EN.panelSidebarNav.pinnedSectionTitle)).toBeTruthy();
		expect(screen.getAllByRole("link", { name: "Dashboard" })).toHaveLength(2);
	});

	it("announces the page once the breadcrumb is ready", () => {
		state.breadcrumb = { kind: "ready", items: [{ label: "Rewards", href: "/rewards", icon: Wallet }] };
		renderPanel();

		expect(document.querySelector(".sr-only[aria-live='polite']")?.textContent).toContain("Rewards");
	});

	it("drops the pinned pages that do not match a search", async () => {
		renderPanel();
		fireEvent.change(screen.getByRole("searchbox", { name: "Search sidebar menu" }), { target: { value: "Dashboard" } });

		// The search box commits after its debounce.
		await waitFor(() => {
			expect(screen.queryByRole("link", { name: /Account/u })).toBeNull();
		});
		expect(screen.getByRole("link", { name: /Dashboard/u })).toBeTruthy();
	});

	it("explains a role with no portal access instead of an empty menu", () => {
		state.capabilities = [];
		state.membership = membershipFixture("CASHIER");
		renderPanel();

		expect(screen.getByText("No portal access configured for CASHIER.")).toBeTruthy();
	});
});

describe("MerchantSidebarPanel: enrollment lock", () => {
	const LOCKS: readonly (readonly [EnrollmentReason, string])[] = [
		["mfa_enrollment", "Set up two-factor authentication to unlock navigation."],
		["email_verification", "Verify your email to unlock navigation."],
	];
	it.each(LOCKS)("tells a member who must finish %s why the menu is locked, and offers only Account", (enrollmentReason, notice) => {
		state.lock = { isLocked: true, enrollmentReason, disabledTooltip: "Locked" };
		state.pinnedUrls = ["/dashboard", "/account"];
		renderPanel();

		expect(screen.getByText(new RegExp(`^${notice}`, "u"))).toBeTruthy();
		expect(menuLabels()).toEqual(["Account"]);
	});
});

describe("MerchantSidebarPanel: the account row", () => {
	it("shows the name the server saw while the session profile loads", () => {
		state.profile = { fullName: "Guest", email: "", isLoading: true };
		renderPanel({ name: "Ada (server)", email: "ada@server.test" });

		expect(accountProps()).toMatchObject({ name: "Ada (server)", email: "ada@server.test" });
	});

	it("shows the session's own profile once loaded, or while loading without a server identity", () => {
		renderPanel({ name: "Ada (server)", email: "ada@server.test" });
		expect(accountProps()).toMatchObject({ name: "Ada Owner", email: "ada@example.com" });
		cleanup();

		state.profile = { fullName: "Guest", email: "", isLoading: true };
		renderPanel(null);
		expect(accountProps()).toMatchObject({ name: "Guest", email: "" });
	});

	it("offers the pages the member's role may open, and goes to each through the progress router", () => {
		renderPanel();

		expect(menuLabels()).toEqual(["Account", "Dashboard", "API keys", "Tenant settings"]);
		act((): void => {
			for (const item of accountProps().menuItems ?? []) {
				item.onClick();
			}
		});
		expect(push.mock.calls.map(([href]) => href)).toEqual([
			`/t/${TEST_ORG_SLUG}/account`,
			`/t/${TEST_ORG_SLUG}/dashboard`,
			`/t/${TEST_ORG_SLUG}/api-keys`,
			`/t/${TEST_ORG_SLUG}/settings`,
		]);
	});

	it("hides the dashboard and API keys from a role without them", () => {
		state.can = false;
		renderPanel();

		expect(menuLabels()).toEqual(["Account", "Tenant settings"]);
	});

	it("signs the member out", () => {
		renderPanel();

		accountProps().onLogout();

		expect(logout).toHaveBeenCalledTimes(1);
	});
});
