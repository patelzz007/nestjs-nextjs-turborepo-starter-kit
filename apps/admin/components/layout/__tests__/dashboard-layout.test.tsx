// @vitest-environment jsdom
// The dashboard layout's own wiring (its chrome — sidebar, top bar, palette, guard — are probes with their own
// suites): the page inside the route guard; the command palette opened from the top bar's search and from the
// keyboard, and closed again; the sidebar's branches toggled and its links followed through the sidebar store; the
// skip link moving focus to the page; and the page's title taken from its breadcrumb.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ClientTestProviders } from "@workspace/client/testing/client-test-providers";
import { PERMISSION } from "@workspace/shared";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AdminBreadcrumbProvider } from "@/components/common/admin-breadcrumb";
import { installJsdomUiShims, installMatchedMediaQueries } from "@/testing/jsdom-ui-shims";
import type { BreadcrumbStatus } from "@workspace/ui/components/breadcrumb-context";
import { UserRound, Users } from "lucide-react";

import { ROUTES } from "@/lib/routes";

import { DashboardLayout } from "../dashboard-layout";

interface SidebarPanelProps {
	readonly onToggleItem: (itemId: string) => void;
	readonly onFollowLink: (href: string) => void;
	readonly user: { readonly name: string };
}

const { setItemExpanded, followLink } = vi.hoisted(() => ({
	setItemExpanded: vi.fn<(pathname: string, itemId: string, isExpanded: boolean) => void>(),
	followLink: vi.fn<(pathname: string, href: string) => void>(),
}));

const PATHNAME = "/users";

/** A breadcrumb status the test puts in place of the provider's own, or `null` to use the provider's. */
const trailOverride = vi.hoisted((): { status: BreadcrumbStatus | null } => ({ status: null }));

vi.mock("@/components/common/admin-breadcrumb", async (importOriginal) => {
	const actual = await importOriginal<typeof import("@/components/common/admin-breadcrumb")>();
	return {
		...actual,
		useAdminBreadcrumb: (): ReturnType<typeof actual.useAdminBreadcrumb> => {
			const breadcrumb = actual.useAdminBreadcrumb();
			return trailOverride.status === null ? breadcrumb : { ...breadcrumb, status: trailOverride.status };
		},
	};
});

vi.mock("next/navigation", () => ({ usePathname: (): string => PATHNAME, useRouter: (): object => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("@workspace/client/lib/features/sidebar/facade", async (importOriginal) => ({
	...(await importOriginal<typeof import("@workspace/client/lib/features/sidebar/facade")>()),
	useSidebarCommands: (): object => ({ setSearchQuery: vi.fn(), setItemExpanded, followLink, moveSectionUp: vi.fn(), moveSectionDown: vi.fn() }),
	useSidebarExpandedItems: (): Readonly<Record<string, boolean>> => ({ "already-open": true }),
	useSidebarSearchQuery: (): string => "",
	useSidebarSectionOrder: (): readonly string[] => [],
}));
vi.mock("@workspace/client/lib/features/command-palette/facade", async (importOriginal) => ({
	...(await importOriginal<typeof import("@workspace/client/lib/features/command-palette/facade")>()),
	useCommandPalettePinnedUrls: (): readonly string[] => [],
}));
vi.mock("@/lib/session/capabilities", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/lib/session/capabilities")>()),
	useSessionPermissionsQuery: (): object => ({ capabilities: [PERMISSION.USER.LIST, PERMISSION.SAMPLE_CATEGORY.CREATE], status: "ready", retry: vi.fn() }),
}));
vi.mock("@/lib/session/super-admin", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/lib/session/super-admin")>()),
	useSuperAdminStatus: (): object => ({ isSuperAdmin: false, isResolved: true }),
}));

function Nothing(): null {
	return null;
}

function SidebarProbe({ onToggleItem, onFollowLink, user }: SidebarPanelProps): React.JSX.Element {
	const toggleClosed = React.useCallback((): void => {
		onToggleItem("closed-branch");
	}, [onToggleItem]);
	const toggleOpen = React.useCallback((): void => {
		onToggleItem("already-open");
	}, [onToggleItem]);
	const follow = React.useCallback((): void => {
		onFollowLink("/merchants");
	}, [onFollowLink]);
	return (
		<nav aria-label="Sidebar">
			<span>{user.name}</span>
			<button type="button" onClick={toggleClosed}>
				Open a branch
			</button>
			<button type="button" onClick={toggleOpen}>
				Close a branch
			</button>
			<button type="button" onClick={follow}>
				Follow a link
			</button>
		</nav>
	);
}

function HeaderProbe({ onOpenSearch, breadcrumb }: { readonly onOpenSearch: () => void; readonly breadcrumb: React.ReactNode }): React.JSX.Element {
	return (
		<header>
			{breadcrumb}
			<button type="button" onClick={onOpenSearch}>
				Search
			</button>
		</header>
	);
}

function PaletteProbe({ setOpen }: { readonly setOpen: (open: boolean) => void }): React.JSX.Element {
	const close = React.useCallback((): void => {
		setOpen(false);
	}, [setOpen]);
	return (
		<div role="dialog" aria-label="Command palette">
			<button type="button" onClick={close}>
				Close palette
			</button>
		</div>
	);
}

function ShellProbe({
	sidebar,
	topbar,
	children,
}: {
	readonly sidebar: React.ReactNode;
	readonly topbar: React.ReactNode;
	readonly children: React.ReactNode;
}): React.JSX.Element {
	return (
		<div>
			{sidebar}
			{topbar}
			<main id="main-content" tabIndex={-1}>
				{children}
			</main>
		</div>
	);
}

function GuardProbe({ children }: { readonly children: React.ReactNode }): React.JSX.Element {
	return <>{children}</>;
}

vi.mock("@/components/layout/sidebar/sidebar", () => ({ AdminSidebarPanel: SidebarProbe }));
vi.mock("@workspace/ui/components/app-shell-header", () => ({ AppShellHeader: HeaderProbe }));
vi.mock("@/components/layout/command-palette.client-only", () => ({ default: PaletteProbe }));
vi.mock("@workspace/client/lib/features/sidebar/store-bound-panel-shell", () => ({ StoreBoundAppPanelShell: ShellProbe }));
vi.mock("@/contexts/authorization/components/route-authorization-guard", () => ({ RouteAuthorizationGuard: GuardProbe }));
vi.mock("@workspace/client/lib/features/network-quality/network-quality-status", () => ({ NetworkQualityStatus: Nothing }));
vi.mock("@workspace/client/lib/features/notifications/notifications-dropdown", () => ({ NotificationsDropdown: Nothing }));
vi.mock("@/components/common/session-status-badge", () => ({ SessionStatusBadge: Nothing }));
vi.mock("@/components/settings/profile-01", () => ({ Profile01: Nothing }));
vi.mock("@workspace/ui/components/scroll-to-top", () => ({ ScrollToTop: Nothing }));

function renderLayout(): void {
	render(
		<AdminBreadcrumbProvider pathname={PATHNAME}>
			<DashboardLayout user={{ name: "Ada Admin", email: "ada@example.com" }} onLogout={vi.fn()}>
				<p>the page</p>
			</DashboardLayout>
		</AdminBreadcrumbProvider>,
		{ wrapper: ClientTestProviders },
	);
}

describe("DashboardLayout", () => {
	installJsdomUiShims();

	beforeEach((): void => {
		document.title = "";
	});

	afterEach((): void => {
		cleanup();
		vi.clearAllMocks();
		trailOverride.status = null;
	});

	it("leaves the page title alone while the trail is still loading", () => {
		trailOverride.status = { kind: "loading" };
		renderLayout();

		expect(screen.getByText("the page")).toBeTruthy();
		expect(document.title).toBe("");
	});

	it("links a crumb the session's permissions open, and titles the page after the last crumb", async () => {
		trailOverride.status = {
			kind: "ready",
			items: [
				{ label: "New category", href: ROUTES.catalog.categories.create, icon: Users },
				{ label: "Ada Admin", icon: UserRound },
			],
		};
		renderLayout();

		expect(screen.getByRole("link", { name: /New category/u }).getAttribute("href")).toBe(ROUTES.catalog.categories.create);
		await vi.waitFor((): void => {
			expect(document.title).toBe("Ada Admin — Admin");
		});
	});

	it("draws the page inside the chrome, titled after its breadcrumb", async () => {
		renderLayout();

		expect(screen.getByText("the page")).toBeTruthy();
		expect(screen.getByText("Ada Admin")).toBeTruthy();
		await vi.waitFor((): void => {
			expect(document.title).toMatch(/ — Admin$/u);
		});
	});

	it("opens the command palette from the search and from the keyboard, and closes it", () => {
		renderLayout();

		fireEvent.click(screen.getByRole("button", { name: "Search" }));
		expect(screen.getByRole("dialog", { name: "Command palette" })).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "Close palette" }));
		expect(screen.queryByRole("dialog", { name: "Command palette" })).toBeNull();

		fireEvent.keyDown(window, { key: "k", metaKey: true });
		fireEvent.keyDown(document, { key: "k", ctrlKey: true });
		expect(screen.getByRole("dialog", { name: "Command palette" })).toBeTruthy();
	});

	it("toggles the sidebar's branches and follows its links through the sidebar store", () => {
		renderLayout();

		fireEvent.click(screen.getByRole("button", { name: "Open a branch" }));
		fireEvent.click(screen.getByRole("button", { name: "Close a branch" }));
		fireEvent.click(screen.getByRole("button", { name: "Follow a link" }));

		expect(setItemExpanded.mock.calls).toEqual([
			[PATHNAME, "closed-branch", true],
			[PATHNAME, "already-open", false],
		]);
		expect(followLink).toHaveBeenCalledWith(PATHNAME, "/merchants");
	});

	it("moves focus to the page from the skip link, and does nothing on a page without one", () => {
		renderLayout();
		const skip = screen.getByRole("button", { name: /skip/iu });

		fireEvent.click(skip);
		expect(document.activeElement?.id).toBe("main-content");

		act((): void => {
			document.getElementById("main-content")?.remove();
		});
		fireEvent.click(skip);
		expect(document.getElementById("main-content")).toBeNull();
	});
});

describe("DashboardLayout with reduced motion", () => {
	installJsdomUiShims();
	installMatchedMediaQueries();

	afterEach((): void => {
		cleanup();
		vi.clearAllMocks();
		vi.unstubAllGlobals();
	});

	it("jumps to the page without smooth scrolling", () => {
		renderLayout();
		const main = document.getElementById("main-content");
		if (main === null) {
			throw new Error("the shell draws the page's main region");
		}
		const scrollIntoView = vi.spyOn(main, "scrollIntoView");

		fireEvent.click(screen.getByRole("button", { name: /skip/iu }));

		expect(scrollIntoView).toHaveBeenCalledWith({ block: "start", behavior: "auto" });
	});
});
