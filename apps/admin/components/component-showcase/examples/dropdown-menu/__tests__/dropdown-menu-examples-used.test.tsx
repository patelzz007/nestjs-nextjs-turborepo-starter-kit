// @vitest-environment jsdom
// The switcher menus: the workspace switcher shows the workspace picked from its list, and the account menu's
// presence submenu marks the status picked and shows it on the menu.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, describe, expect, it } from "vitest";

import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

import { DropdownMenu10Example } from "../dropdown-menu-10";
import { DropdownMenu14Example } from "../dropdown-menu-14";

afterEach((): void => {
	cleanup();
});

function click(element: HTMLElement): void {
	act((): void => {
		fireEvent.click(element);
	});
}

describe("dropdown menu examples, used", () => {
	installJsdomUiShims();

	it("shows the workspace picked from the switcher", () => {
		render(<DropdownMenu10Example />, { wrapper: UiKitTestProviders });
		const trigger = screen.getByRole("button", { name: /Design Studio/u });

		click(trigger);
		click(screen.getByRole("menuitem", { name: /Alex Wong/u }));

		expect(trigger.textContent).toContain("Alex Wong");
	});

	it("marks the presence status picked from the account menu", () => {
		render(<DropdownMenu14Example />, { wrapper: UiKitTestProviders });

		click(screen.getByRole("button", { name: /shadcn/u }));
		click(screen.getByRole("menuitem", { name: /Available/u }));
		click(screen.getByRole("menuitem", { name: /Busy/u }));

		// The presence submenu's own row now names the picked status.
		const presence = screen.getAllByRole("menuitem").find((item: HTMLElement): boolean => item.getAttribute("aria-haspopup") === "menu");
		expect(presence?.textContent).toContain("Busy");
	});
});
