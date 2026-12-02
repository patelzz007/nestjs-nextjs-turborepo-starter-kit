// @vitest-environment jsdom
// The thin styled parts no other test renders: the menubar's checkbox, radio and submenu items, the avatar group
// with its overflow count and corner badge, the progress label and value, and the navigation menu's indicator.
import { cleanup, render, screen } from "@testing-library/react";
import * as React from "react";
import { afterEach, describe, expect, it } from "vitest";

import { UiKitTestProviders } from "../../testing/ui-kit-test-providers";
import { Avatar, AvatarBadge, AvatarFallback, AvatarGroup, AvatarGroupCount } from "../avatar";
import {
	Menubar,
	MenubarCheckboxItem,
	MenubarContent,
	MenubarMenu,
	MenubarPortal,
	MenubarRadioGroup,
	MenubarRadioItem,
	MenubarSub,
	MenubarSubContent,
	MenubarSubTrigger,
	MenubarTrigger,
} from "../menubar";
import { NavigationMenu, NavigationMenuContent, NavigationMenuIndicator, NavigationMenuItem, NavigationMenuList, NavigationMenuTrigger } from "../navigation-menu";
import { Progress, ProgressLabel, ProgressValue } from "../progress";

afterEach((): void => {
	cleanup();
});

describe("Menubar item parts", () => {
	it("draws checkbox and radio items, and a submenu with its trigger and content", (): void => {
		render(
			<Menubar>
				<MenubarMenu open>
					<MenubarTrigger>View</MenubarTrigger>
					<MenubarContent>
						<MenubarCheckboxItem checked>Show ruler</MenubarCheckboxItem>
						<MenubarRadioGroup value="fit">
							<MenubarRadioItem value="fit">Fit</MenubarRadioItem>
							<MenubarRadioItem value="fill">Fill</MenubarRadioItem>
						</MenubarRadioGroup>
						<MenubarSub open>
							<MenubarSubTrigger inset>Zoom</MenubarSubTrigger>
							<MenubarSubContent>
								<MenubarCheckboxItem checked={false}>Snap</MenubarCheckboxItem>
							</MenubarSubContent>
						</MenubarSub>
					</MenubarContent>
				</MenubarMenu>
			</Menubar>,
			{ wrapper: UiKitTestProviders },
		);
		expect(screen.getByRole("menuitemcheckbox", { name: "Show ruler" }).getAttribute("aria-checked")).toBe("true");
		expect(screen.getByRole("menuitemradio", { name: "Fit" }).getAttribute("aria-checked")).toBe("true");
		expect(screen.getByRole("menuitemradio", { name: "Fill" }).getAttribute("aria-checked")).toBe("false");
		expect(document.querySelector("[data-slot=menubar-sub-trigger]")?.textContent).toContain("Zoom");
		expect(screen.getByRole("menuitemcheckbox", { name: "Snap" }).getAttribute("aria-checked")).toBe("false");
	});

	it("portals a menu's children out of the bar", (): void => {
		const { container } = render(
			<Menubar>
				<MenubarMenu open>
					<MenubarTrigger>File</MenubarTrigger>
					<MenubarPortal>
						<p>Ported</p>
					</MenubarPortal>
				</MenubarMenu>
			</Menubar>,
			{ wrapper: UiKitTestProviders },
		);
		expect(container.contains(screen.getByText("Ported"))).toBe(false);
	});
});

describe("Avatar group parts", () => {
	it("stacks avatars, counts the rest, and pins a badge to a corner", (): void => {
		render(
			<AvatarGroup>
				<Avatar>
					<AvatarFallback>AB</AvatarFallback>
					<AvatarBadge aria-label="Online" />
				</Avatar>
				<AvatarGroupCount>+3</AvatarGroupCount>
			</AvatarGroup>,
		);
		expect(document.querySelector("[data-slot=avatar-group]")).not.toBeNull();
		expect(document.querySelector("[data-slot=avatar-group-count]")?.textContent).toBe("+3");
		expect(screen.getByLabelText("Online").dataset.slot).toBe("avatar-badge");
	});
});

describe("Progress text parts", () => {
	it("names the bar and shows its value", (): void => {
		render(
			<Progress value={40}>
				<ProgressLabel>Upload</ProgressLabel>
				<ProgressValue />
			</Progress>,
		);
		expect(screen.getByRole("progressbar", { name: "Upload" })).toBeTruthy();
		expect(document.querySelector("[data-slot=progress-value]")?.textContent).toBe("40%");
	});
});

describe("NavigationMenu indicator and content", () => {
	it("marks the trigger and renders the open panel", (): void => {
		render(
			<NavigationMenu value="docs">
				<NavigationMenuList>
					<NavigationMenuItem value="docs">
						<NavigationMenuTrigger>
							Docs
							<NavigationMenuIndicator data-testid="indicator" />
						</NavigationMenuTrigger>
						<NavigationMenuContent>Guides</NavigationMenuContent>
					</NavigationMenuItem>
				</NavigationMenuList>
			</NavigationMenu>,
			{ wrapper: UiKitTestProviders },
		);
		expect(screen.getByTestId("indicator")).toBeTruthy();
		expect(document.querySelector("[data-slot=navigation-menu-content]")?.textContent).toBe("Guides");
	});
});
