// @vitest-environment jsdom
// The order search with a status filter: the clear button empties the search, and each status ticked in the filter
// counts on its trigger until it is unticked again.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, describe, expect, it } from "vitest";

import { InputGroup37Example } from "@/components/component-showcase/examples/input-group/input-group-37";
import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

afterEach((): void => {
	cleanup();
});

function toggle(status: string): void {
	act((): void => {
		fireEvent.click(screen.getByRole("checkbox", { name: status }));
	});
}

describe("InputGroup37Example", (): void => {
	installJsdomUiShims();

	it("clears the search, and counts the ticked statuses on the filter", (): void => {
		render(<InputGroup37Example />, { wrapper: UiKitTestProviders });
		const search = screen.getByPlaceholderText("Search orders...");

		fireEvent.change(search, { target: { value: "INV-1" } });
		fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
		expect(search).toHaveProperty("value", "");
		expect(screen.queryByRole("button", { name: "Clear search" })).toBeNull();

		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: "Filter order status" }));
		});
		toggle("Pending");
		toggle("Shipped");
		expect(screen.getByRole("button", { name: "Filter order status", hidden: true }).textContent).toContain("2");

		toggle("Pending");
		expect(screen.getByRole("button", { name: "Filter order status", hidden: true }).textContent).toContain("1");
		expect(screen.getByRole("checkbox", { name: "Pending" }).getAttribute("aria-checked")).toBe("false");
	});
});
