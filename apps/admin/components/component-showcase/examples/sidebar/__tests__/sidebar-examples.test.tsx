// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { describe, expect, it } from "vitest";

import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";
import { Sidebar1Example } from "@/components/component-showcase/examples/sidebar/sidebar-1";
import { Sidebar2Example } from "@/components/component-showcase/examples/sidebar/sidebar-2";
import { Sidebar3Example } from "@/components/component-showcase/examples/sidebar/sidebar-3";
import { Sidebar5Example } from "@/components/component-showcase/examples/sidebar/sidebar-5";

/** The desktop panel's root, which carries the open state as `data-state`. */
function sidebarPanel(): Element | null {
	return document.querySelector('[data-slot="sidebar"][data-state]');
}

describe("Sidebar gallery example interactions", (): void => {
	installJsdomUiShims();

	it("collapses the icon rail from the trigger without touching the app shell's sidebar cookie", (): void => {
		const cookieBefore = document.cookie;
		render(<Sidebar2Example />, { wrapper: UiKitTestProviders });
		expect(sidebarPanel()?.getAttribute("data-state")).toBe("expanded");

		// The header trigger, not the rail strip on the panel edge (which shares its label).
		const trigger = screen.getAllByRole("button", { name: "Toggle sidebar" }).find((button) => button.dataset.slot === "sidebar-trigger");
		expect(trigger).toBeDefined();
		if (trigger !== undefined) {
			fireEvent.click(trigger);
		}

		expect(sidebarPanel()?.getAttribute("data-state")).toBe("collapsed");
		expect(document.cookie).toBe(cookieBefore);
	});

	it("opens and closes a docs page's sub-pages from its own row", (): void => {
		render(<Sidebar3Example />, { wrapper: UiKitTestProviders });
		// A docs page row, not a section label: its sub-pages list is named by aria-controls.
		const row = document.querySelector<HTMLElement>('button[aria-controls^="docs-sub-"][aria-expanded="false"]');
		if (row === null) {
			throw new Error("no collapsed docs page");
		}

		fireEvent.click(row);
		expect(row.getAttribute("aria-expanded")).toBe("true");
		fireEvent.click(row);
		expect(row.getAttribute("aria-expanded")).toBe("false");
	});

	it("restarts the project refresh when it is pressed again, and keeps Enter in the filter from submitting", (): void => {
		render(<Sidebar5Example />, { wrapper: UiKitTestProviders });
		const refresh = screen.getByRole("button", { name: "Refresh projects" });

		fireEvent.click(refresh);
		fireEvent.click(refresh);
		expect(refresh.querySelector(".animate-spin")).not.toBeNull();

		const filter = screen.getByLabelText("Filter projects");
		const form = filter.closest("form");
		if (form === null) {
			throw new Error("the filter is a form");
		}
		expect(fireEvent.submit(form)).toBe(false);
	});

	it("filters the docs navigation down to the pages that match the query", (): void => {
		render(<Sidebar3Example />, { wrapper: UiKitTestProviders });
		expect(screen.getByText("Anatomy")).toBeTruthy();

		fireEvent.change(screen.getByLabelText("Search the documentation"), { target: { value: "row" } });

		expect(screen.getByText("Row selection")).toBeTruthy();
		expect(screen.queryByText("Anatomy")).toBeNull();
	});

	it("switches the workspace from the header's menu", (): void => {
		render(<Sidebar1Example />, { wrapper: UiKitTestProviders });
		const [switcher] = screen.getAllByRole("button", { name: /Northwind Labs/u });

		fireEvent.click(switcher ?? document.body);
		fireEvent.click(screen.getByRole("menuitem", { name: /Acme Robotics/u }));

		expect(screen.getAllByRole("button", { name: /Acme Robotics/u }).length).toBeGreaterThan(0);
	});

	it("keeps a page with all its sub-pages when the query matches the page itself", (): void => {
		render(<Sidebar3Example />, { wrapper: UiKitTestProviders });

		fireEvent.change(screen.getByLabelText("Search the documentation"), { target: { value: "sideb" } });

		// "Anatomy" does not match on its own: it stays because its page does.
		expect(screen.getByText("Anatomy")).toBeTruthy();
		expect(screen.queryByText("Installation")).toBeNull();
	});
});
