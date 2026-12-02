// @vitest-environment jsdom
// The contact search's status filter: ticking statuses counts them on the trigger, unticking takes one away, and the
// search field's clear button empties it.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, describe, expect, it } from "vitest";

import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

import { InputGroup39Example } from "../input-group-39";

afterEach((): void => {
	cleanup();
});

function toggle(status: string): void {
	act((): void => {
		fireEvent.click(screen.getByRole("checkbox", { name: new RegExp(`^${status}`, "u") }));
	});
}

describe("InputGroup39Example", () => {
	installJsdomUiShims();

	it("counts the ticked statuses on the filter, and takes one away when it is unticked", () => {
		render(<InputGroup39Example />, { wrapper: UiKitTestProviders });
		const filter = screen.getByRole("button", { name: "Filter contacts" });
		expect(filter.textContent).toContain("Status");

		act((): void => {
			fireEvent.click(filter);
		});
		toggle("Active");
		toggle("Lead");
		expect(filter.textContent).toContain("2");
		toggle("Active");
		expect(filter.textContent).toContain("1");
	});

	it("clears the search", () => {
		render(<InputGroup39Example />, { wrapper: UiKitTestProviders });
		const search = screen.getByPlaceholderText("Search contacts...");
		fireEvent.change(search, { target: { value: "ada" } });

		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
		});

		expect(search).toHaveProperty("value", "");
	});
});
