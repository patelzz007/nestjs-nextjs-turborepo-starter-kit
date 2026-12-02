// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { breadcrumbPageLabel, type BreadcrumbStatus } from "../breadcrumb-context";
import { PanelSidebarFooterNav, PanelSidebarNav, PanelSidebarRouteAnnouncer, type PanelSidebarPinnedItem } from "../panel-sidebar-nav";
import type { PanelSidebarLinkProps } from "../panel-sidebar-nav-item";
import { PANEL_SIDEBAR_SEARCH_DEBOUNCE_MS } from "../panel-sidebar-search";
import { SidebarProvider } from "../sidebar";
import { UiKitLabelsProvider } from "../ui-kit-labels-provider";
import { UI_KIT_LABELS_EN } from "@workspace/ui/lib/labels/en";
import type { UiKitLabels, UiKitLabelsOverride } from "@workspace/ui/lib/labels/ui-kit-labels";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { buildSidebarView, type SidebarMenuDataLike } from "@workspace/ui/lib/sidebar/menu-view";
import { createNoopSidebarStorage } from "@workspace/ui/lib/sidebar/storage";
import { accessibilityViolations } from "../../testing/axe";

/** The shell's mobile drawer, as `useSidebarControls()` reports it. */
const mobile = vi.hoisted(() => ({ isMobile: false, setOpenMobile: vi.fn<(open: boolean) => void>() }));

vi.mock("../sidebar", async (importOriginal) => {
	const actual = await importOriginal<typeof import("../sidebar")>();
	return {
		...actual,
		useSidebarControls: (): ReturnType<typeof actual.useSidebarControls> => ({
			...actual.useSidebarControls(),
			isMobile: mobile.isMobile,
			setOpenMobile: mobile.setOpenMobile,
		}),
	};
});

const EN = UI_KIT_LABELS_EN.panelSidebarNav;

/** A per-usage override of two strings — the rest must still come from the family. */
const PARTIAL_OVERRIDE = {
	navigationAriaLabel: "Navigation principale",
	itemUnavailableTitle: "Indisponible pour le moment",
} satisfies UiKitLabelsOverride<"panelSidebarNav">;

/** A label set whose `panelSidebarNav` family differs from English — proves the provider supplies the copy. */
const GERMAN_LABELS: UiKitLabels = {
	...UI_KIT_LABELS_EN,
	panelSidebarNav: {
		...UI_KIT_LABELS_EN.panelSidebarNav,
		navigationAriaLabel: "Hauptnavigation",
		secondaryNavigationAriaLabel: "Konto",
		routeAnnouncement: (pageLabel: string): string => `Navigiert zu ${pageLabel}`,
	},
};

const MENU: SidebarMenuDataLike = {
	sections: [
		{
			title: "Main",
			items: [
				{ id: "home", title: "Home", url: "/" },
				{ id: "settings", title: "Settings", url: "/settings", children: [{ id: "general", title: "General settings for the whole workspace", url: "/settings/general" }] },
				{ id: "billing", title: "Billing", url: "/billing", disabled: true },
			],
		},
	],
	bottomItems: [{ id: "account", title: "Account", url: "/account" }],
};

function TestLink({ href, children, ...props }: PanelSidebarLinkProps & { readonly href: string }): React.JSX.Element {
	return (
		<a href={href} {...props}>
			{children}
		</a>
	);
}

function renderLink(href: string): React.ReactElement<PanelSidebarLinkProps> {
	return <TestLink href={href} />;
}

function renderIcon(): React.ReactNode {
	return null;
}

interface HarnessProps {
	readonly pathname: string;
	readonly expandedItems?: Readonly<Record<string, boolean>>;
	readonly searchQuery?: string;
	readonly pinnedItems?: readonly PanelSidebarPinnedItem[];
	readonly onToggleExpand?: (itemId: string) => void;
	readonly onFollowLink?: () => void;
	readonly onSearchQueryChange?: (query: string) => void;
	readonly labels?: UiKitLabelsOverride<"panelSidebarNav">;
	readonly menu?: SidebarMenuDataLike;
}

function Harness({
	menu = MENU,
	pathname,
	expandedItems = {},
	searchQuery = "",
	pinnedItems = [],
	onToggleExpand = vi.fn(),
	onFollowLink,
	onSearchQueryChange = vi.fn(),
	labels,
}: HarnessProps): React.JSX.Element {
	const view = buildSidebarView({ menu, pathname, sectionOrder: null, searchQuery });
	const merged = { ...view.routeState.autoExpandedItems, ...expandedItems };
	return (
		<SidebarProvider storage={createNoopSidebarStorage()}>
			<PanelSidebarNav
				view={view}
				pathname={pathname}
				expandedItems={merged}
				onToggleExpand={onToggleExpand}
				onFollowLink={onFollowLink}
				renderLink={renderLink}
				renderIcon={renderIcon}
				searchQuery={searchQuery}
				onSearchQueryChange={onSearchQueryChange}
				pinnedItems={pinnedItems}
				onMoveSectionUp={vi.fn()}
				onMoveSectionDown={vi.fn()}
				labels={labels}
			/>
			<PanelSidebarFooterNav
				view={view}
				expandedItems={merged}
				onToggleExpand={onToggleExpand}
				onFollowLink={onFollowLink}
				renderLink={renderLink}
				renderIcon={renderIcon}
				searchQuery={searchQuery}
				labels={labels}
			/>
		</SidebarProvider>
	);
}

beforeEach((): void => {
	window.matchMedia = vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() });
});

afterEach((): void => {
	cleanup();
	vi.useRealTimers();
});

describe("PanelSidebarNav", () => {
	it("has no serious accessibility problems (enhancement 3.2)", async (): Promise<void> => {
		render(<Harness pathname="/settings/general" />, { wrapper: UiKitTestProviders });
		await expect(accessibilityViolations(document.body)).resolves.toStrictEqual([]);
	});

	it("renders the menu inside a named nav landmark and bottom items inside a second one", () => {
		render(<Harness pathname="/" />, { wrapper: UiKitTestProviders });

		expect(screen.getByRole("navigation", { name: EN.navigationAriaLabel }).contains(screen.getByRole("link", { name: "Home" }))).toBe(true);
		expect(screen.getByRole("navigation", { name: EN.secondaryNavigationAriaLabel }).contains(screen.getByRole("link", { name: "Account" }))).toBe(true);
	});

	it("renders navigating leaves as links with aria-current on the current page only", () => {
		render(<Harness pathname="/settings/general" />, { wrapper: UiKitTestProviders });

		const general = screen.getByRole("link", { name: "General settings for the whole workspace" });
		expect(general.getAttribute("href")).toBe("/settings/general");
		expect(general.getAttribute("aria-current")).toBe("page");
		expect(screen.getByRole("link", { name: "Home" }).getAttribute("aria-current")).toBeNull();
	});

	it("gives a truncated label its full text as the row title", () => {
		render(<Harness pathname="/settings/general" />, { wrapper: UiKitTestProviders });

		expect(screen.getByRole("link", { name: "General settings for the whole workspace" }).getAttribute("title")).toBe("General settings for the whole workspace");
	});

	it("renders branches as disclosure buttons that control their nested list", () => {
		const onToggleExpand = vi.fn<(itemId: string) => void>();
		render(<Harness pathname="/" onToggleExpand={onToggleExpand} />, { wrapper: UiKitTestProviders });

		const settings = screen.getByRole("button", { name: "Settings" });
		expect(settings.getAttribute("aria-expanded")).toBe("false");
		const group = document.getElementById(settings.getAttribute("aria-controls") ?? "");
		// A real list (its items announced as "list, n items"), named by the branch it opens.
		expect(group?.tagName).toBe("UL");
		expect(group?.hasAttribute("role")).toBe(false);
		expect(group?.getAttribute("aria-label")).toBe("Settings");
		fireEvent.click(settings);
		expect(onToggleExpand).toHaveBeenCalledWith("settings");
	});

	it("sizes an indented nested group to the space beside its indent, so its rows are never clipped", () => {
		render(<Harness pathname="/" />, { wrapper: UiKitTestProviders });

		const settings = screen.getByRole("button", { name: "Settings" });
		const group = document.getElementById(settings.getAttribute("aria-controls") ?? "");
		// `w-full` plus the `ml-5` indent overflows the collapse wrapper, which clips the active pill's right corners.
		expect(group?.classList.contains("ml-5")).toBe(true);
		expect(group?.classList.contains("w-auto")).toBe(true);
		expect(group?.classList.contains("w-full")).toBe(false);
	});

	it("announces a disabled item as an unavailable link that never navigates", () => {
		render(<Harness pathname="/" />, { wrapper: UiKitTestProviders });

		const billing = screen.getByRole("link", { name: "Billing" });
		expect(billing.getAttribute("aria-disabled")).toBe("true");
		expect(billing.hasAttribute("href")).toBe(false);
		expect(billing.getAttribute("title")).toBe(EN.itemUnavailableTitle);
	});

	it("marks only unavailable items with a decorative lock — a cue that does not rely on colour", () => {
		render(<Harness pathname="/" />, { wrapper: UiKitTestProviders });

		const billingLock = screen.getByRole("link", { name: "Billing" }).querySelector('[data-slot="panel-sidebar-nav-unavailable"]');
		expect(billingLock?.getAttribute("aria-hidden")).toBe("true");
		expect(screen.getByRole("link", { name: "Home" }).querySelector('[data-slot="panel-sidebar-nav-unavailable"]')).toBeNull();
	});

	it("closes the mobile drawer when a link is followed, and leaves the desktop rail alone", () => {
		mobile.isMobile = true;
		render(<Harness pathname="/" />, { wrapper: UiKitTestProviders });
		fireEvent.click(screen.getByRole("link", { name: "Home" }));
		expect(mobile.setOpenMobile).toHaveBeenCalledWith(false);

		cleanup();
		mobile.setOpenMobile.mockClear();
		mobile.isMobile = false;
		render(<Harness pathname="/" />, { wrapper: UiKitTestProviders });
		fireEvent.click(screen.getByRole("link", { name: "Home" }));
		expect(mobile.setOpenMobile).not.toHaveBeenCalled();
	});

	it("tells the app when a menu, bottom or pinned link is followed — never on a branch toggle or an unavailable item", () => {
		const onFollowLink = vi.fn<() => void>();
		render(<Harness pathname="/settings/general" onFollowLink={onFollowLink} pinnedItems={[{ title: "Reports", url: "/reports" }]} />, { wrapper: UiKitTestProviders });

		fireEvent.click(screen.getByRole("button", { name: "Settings" }));
		fireEvent.click(screen.getByRole("link", { name: "Billing" }));
		expect(onFollowLink).not.toHaveBeenCalled();

		fireEvent.click(screen.getByRole("link", { name: "General settings for the whole workspace" }));
		fireEvent.click(screen.getByRole("link", { name: "Account" }));
		fireEvent.click(screen.getByRole("link", { name: "Reports" }));
		expect(onFollowLink).toHaveBeenCalledTimes(3);
	});

	it("renders pinned pages as links, a disabled pin as unavailable", () => {
		render(
			<Harness
				pathname="/billing"
				pinnedItems={[
					{ title: "Account", url: "/account" },
					{ title: "Reports", url: "/reports", disabled: true },
				]}
			/>,
			{ wrapper: UiKitTestProviders },
		);

		expect(screen.getAllByRole("link", { name: "Account" }).some((element) => element.getAttribute("href") === "/account")).toBe(true);
		expect(screen.getByRole("link", { name: "Reports" }).getAttribute("aria-disabled")).toBe("true");
	});

	it("lights a branch row when its own page is the closest match and no child is", () => {
		render(<Harness pathname="/settings/unmapped" />, { wrapper: UiKitTestProviders });

		expect(screen.getByRole("button", { name: "Settings" }).dataset.active).toBe("true");
	});

	it("marks a pinned page that is the current page as current", () => {
		render(<Harness pathname="/reports" pinnedItems={[{ title: "Reports", url: "/reports" }]} />, { wrapper: UiKitTestProviders });

		expect(screen.getByRole("link", { name: "Reports" }).getAttribute("aria-current")).toBe("page");
	});

	it("says so when a search finds nothing", () => {
		render(<Harness pathname="/" searchQuery="zzz" />, { wrapper: UiKitTestProviders });

		expect(screen.getByText(EN.noResultsTitle).closest("[role=status]")).not.toBeNull();
	});

	it("draws no secondary navigation for a menu without bottom items", () => {
		render(<Harness pathname="/" menu={{ sections: MENU.sections, bottomItems: [] }} />, { wrapper: UiKitTestProviders });

		expect(screen.queryByRole("navigation", { name: EN.secondaryNavigationAriaLabel })).toBeNull();
		expect(screen.getByRole("navigation", { name: EN.navigationAriaLabel })).toBeTruthy();
	});

	it("commits the search after the debounce, and clear commits at once", () => {
		vi.useFakeTimers();
		const onSearchQueryChange = vi.fn<(query: string) => void>();
		render(<Harness pathname="/" onSearchQueryChange={onSearchQueryChange} />, { wrapper: UiKitTestProviders });

		fireEvent.change(screen.getByLabelText(EN.searchAriaLabel), { target: { value: "bill" } });
		expect(onSearchQueryChange).not.toHaveBeenCalled();
		fireEvent.click(screen.getByLabelText(EN.clearSearchAriaLabel));
		act(() => {
			vi.advanceTimersByTime(PANEL_SIDEBAR_SEARCH_DEBOUNCE_MS * 2);
		});

		expect(onSearchQueryChange).not.toHaveBeenCalledWith("bill");
		expect(screen.getByLabelText<HTMLInputElement>(EN.searchAriaLabel).value).toBe("");
	});
});

describe("PanelSidebarRouteAnnouncer", () => {
	it("announces the resolved page label, never a raw URL segment", () => {
		const status: BreadcrumbStatus = { kind: "ready", items: [] };
		render(<PanelSidebarRouteAnnouncer pageLabel="Free coffee" />, { wrapper: UiKitTestProviders });

		expect(screen.getByRole("status").textContent).toBe(EN.routeAnnouncement("Free coffee"));
		expect(breadcrumbPageLabel(status)).toBeNull();
	});

	it("announces nothing while the page has no name yet", () => {
		render(<PanelSidebarRouteAnnouncer pageLabel={null} />, { wrapper: UiKitTestProviders });

		expect(screen.getByRole("status").textContent).toBe("");
	});
});

describe("panelSidebarNav labels", () => {
	it("reads the family from the nearest UiKitLabelsProvider", () => {
		render(
			<UiKitLabelsProvider labels={GERMAN_LABELS}>
				<Harness pathname="/" />
				<PanelSidebarRouteAnnouncer pageLabel="Startseite" />
			</UiKitLabelsProvider>,
		);

		expect(screen.getByRole("navigation", { name: GERMAN_LABELS.panelSidebarNav.navigationAriaLabel })).toBeTruthy();
		expect(screen.getByRole("navigation", { name: GERMAN_LABELS.panelSidebarNav.secondaryNavigationAriaLabel })).toBeTruthy();
		expect(screen.getByText(GERMAN_LABELS.panelSidebarNav.routeAnnouncement("Startseite"))).toBeTruthy();
	});

	it("lays a partial labels prop over the family for this usage only", () => {
		render(<Harness pathname="/" labels={PARTIAL_OVERRIDE} />, { wrapper: UiKitTestProviders });

		expect(screen.getByRole("navigation", { name: PARTIAL_OVERRIDE.navigationAriaLabel })).toBeTruthy();
		expect(screen.getByRole("link", { name: "Billing" }).getAttribute("title")).toBe(PARTIAL_OVERRIDE.itemUnavailableTitle);
		// Strings the override leaves out still come from the family.
		expect(screen.getByLabelText(EN.searchAriaLabel)).toBeTruthy();
		expect(screen.getByRole("navigation", { name: EN.secondaryNavigationAriaLabel })).toBeTruthy();
	});

	it("throws without a UiKitLabelsProvider", () => {
		expect(() => render(<PanelSidebarRouteAnnouncer pageLabel="Home" />)).toThrow('"panelSidebarNav" labels');
	});
});
