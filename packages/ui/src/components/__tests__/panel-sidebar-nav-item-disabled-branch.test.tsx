// @vitest-environment jsdom
// A disabled branch of the panel sidebar's nav tree: still a disclosure button, but announced as unavailable, titled
// with the unavailable explanation, marked with the lock instead of the chevron, and never toggled.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PanelSidebarNavItem, type PanelSidebarLinkProps } from "../panel-sidebar-nav-item";
import { SidebarMenu, SidebarProvider } from "../sidebar";
import type { SidebarMenuItemLike } from "@workspace/ui/lib/sidebar/menu-view";
import { createNoopSidebarStorage } from "@workspace/ui/lib/sidebar/storage";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";

const UNAVAILABLE = "Not on your plan";

const REPORTS: SidebarMenuItemLike = {
	id: "reports",
	title: "Reports",
	url: "/reports",
	disabled: true,
	children: [{ id: "sales", title: "Sales", url: "/reports/sales" }],
};

function renderLink(href: string): React.ReactElement<PanelSidebarLinkProps> {
	return <a href={href}>{href}</a>;
}

function renderIcon(): React.ReactNode {
	return null;
}

beforeEach((): void => {
	window.matchMedia = vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() });
});

afterEach((): void => {
	cleanup();
});

describe("PanelSidebarNavItem disabled branch", () => {
	it("is an unavailable disclosure with a lock, and never toggles", () => {
		const onToggleExpand = vi.fn<(itemId: string) => void>();
		render(
			<SidebarProvider storage={createNoopSidebarStorage()}>
				<SidebarMenu>
					<PanelSidebarNavItem
						item={REPORTS}
						activeItems={{}}
						expandedItems={{}}
						onToggleExpand={onToggleExpand}
						renderLink={renderLink}
						renderIcon={renderIcon}
						searchQuery=""
						isSearching={false}
						unavailableTitle={UNAVAILABLE}
					/>
				</SidebarMenu>
			</SidebarProvider>,
			{ wrapper: UiKitTestProviders },
		);

		const branch = screen.getByRole("button", { name: "Reports" });
		expect(branch.getAttribute("aria-disabled")).toBe("true");
		expect(branch.getAttribute("title")).toBe(UNAVAILABLE);
		expect(branch.querySelector('[data-slot="panel-sidebar-nav-unavailable"]')).not.toBeNull();

		fireEvent.click(branch);
		expect(onToggleExpand).not.toHaveBeenCalled();
	});
});
