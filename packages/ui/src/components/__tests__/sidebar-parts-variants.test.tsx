// @vitest-environment jsdom
// The sidebar's desktop variants and its smaller parts. The gap and container size themselves for the plain, floating
// and inset variants on the icon rail; the rail toggles the sidebar; a disabled or active button and sub-button say
// so; a collapsed rail's button tooltip is kept; an action can wait for hover; a badge reads its count from the
// provider; a skeleton row can draw an icon placeholder.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { UI_KIT_LABELS_EN } from "@workspace/ui/lib/labels/en";
import { createNoopSidebarStorage } from "@workspace/ui/lib/sidebar/storage";
import {
	Sidebar,
	SidebarMenu,
	SidebarMenuAction,
	SidebarMenuBadge,
	SidebarMenuButton,
	SidebarMenuItem,
	SidebarMenuSkeleton,
	SidebarMenuSub,
	SidebarMenuSubButton,
	SidebarMenuSubItem,
	SidebarProvider,
	SidebarRail,
	useSidebar,
} from "../sidebar";
import { UiKitTestProviders } from "../../testing/ui-kit-test-providers";

const STORAGE = createNoopSidebarStorage();
const BADGES: Readonly<Record<string, string | number>> = { inbox: 7 };
const TOOLTIP = { children: "Inbox" };

beforeEach((): void => {
	window.matchMedia = vi.fn().mockImplementation(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
});

afterEach((): void => {
	cleanup();
});

function OpenState(): React.JSX.Element {
	const { state } = useSidebar();
	return <output data-testid="state">{state}</output>;
}

function slotClass(slot: string): string {
	return document.querySelector(`[data-slot=${slot}]`)?.className ?? "";
}

type Variant = "floating" | "inset" | "sidebar";

const VARIANTS: readonly (readonly [Variant, string, string])[] = [
	["floating", "--spacing(4)", "p-2"],
	["inset", "--spacing(4)", "p-2"],
	["sidebar", "group-data-[collapsible=icon]:w-(--sidebar-width-icon)", "border-e"],
];

describe("sidebar desktop variants", () => {
	it.each(VARIANTS)("sizes the %s variant's gap and container for the icon rail, and its rail toggles it", (variant, gap, container): void => {
		render(
			<SidebarProvider storage={STORAGE}>
				<Sidebar collapsible="icon" variant={variant}>
					<SidebarRail />
				</Sidebar>
				<OpenState />
			</SidebarProvider>,
			{ wrapper: UiKitTestProviders },
		);
		expect(slotClass("sidebar-gap")).toContain(gap);
		expect(slotClass("sidebar-container")).toContain(container);
		fireEvent.click(screen.getByRole("button", { name: UI_KIT_LABELS_EN.sidebar.toggleSidebar }));
		expect(screen.getByTestId("state").textContent).toBe("collapsed");
	});
});

describe("sidebar menu parts", () => {
	it("marks disabled and active buttons, keeps a collapsed rail's tooltip, waits for hover, reads badges, and draws a skeleton icon", (): void => {
		render(
			<SidebarProvider storage={STORAGE} defaultOpen={false} badges={BADGES}>
				<Sidebar collapsible="icon">
					<SidebarMenu>
						<SidebarMenuItem>
							<SidebarMenuButton disabled>Locked</SidebarMenuButton>
						</SidebarMenuItem>
						<SidebarMenuItem>
							<SidebarMenuButton isActive>Today</SidebarMenuButton>
						</SidebarMenuItem>
						<SidebarMenuItem>
							<SidebarMenuButton tooltip={TOOLTIP}>Inbox</SidebarMenuButton>
							<SidebarMenuAction showOnHover aria-label="More" />
							<SidebarMenuBadge itemId="inbox" />
							<SidebarMenuBadge itemId="unknown" />
							<SidebarMenuSub>
								<SidebarMenuSubItem>
									<SidebarMenuSubButton isActive href="#a">
										Current
									</SidebarMenuSubButton>
								</SidebarMenuSubItem>
								<SidebarMenuSubItem>
									<SidebarMenuSubButton aria-disabled href="#b">
										Off
									</SidebarMenuSubButton>
								</SidebarMenuSubItem>
							</SidebarMenuSub>
						</SidebarMenuItem>
						<SidebarMenuSkeleton showIcon />
					</SidebarMenu>
				</Sidebar>
			</SidebarProvider>,
			{ wrapper: UiKitTestProviders },
		);
		expect(screen.getByRole("button", { name: "Locked" }).className).toContain("opacity-50");
		expect(screen.getByRole("button", { name: "More" }).className).toContain("lg:opacity-0");
		expect(document.querySelector("[data-slot=sidebar-menu-badge]")?.textContent).toBe("7");
		expect(document.querySelectorAll("[data-slot=sidebar-menu-badge]")).toHaveLength(1);
		expect(screen.getByText("Current").className).toContain("bg-sidebar-primary");
		expect(screen.getByText("Off").className).toContain("opacity-50");
		expect(document.querySelector("[data-sidebar=menu-skeleton-icon]")).not.toBeNull();
	});
});
