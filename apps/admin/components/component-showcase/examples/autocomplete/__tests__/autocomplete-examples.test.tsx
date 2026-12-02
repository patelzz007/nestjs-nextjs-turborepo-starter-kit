// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Toaster } from "@workspace/ui/components/toast";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { describe, expect, it } from "vitest";

import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";
import { Autocomplete1Example } from "@/components/component-showcase/examples/autocomplete/autocomplete-1";
import { Autocomplete12Example } from "@/components/component-showcase/examples/autocomplete/autocomplete-12";
import { Autocomplete8Example } from "@/components/component-showcase/examples/autocomplete/autocomplete-8";
import { Autocomplete9Example } from "@/components/component-showcase/examples/autocomplete/autocomplete-9";
import { containsQuery, initialsOf } from "@/components/component-showcase/examples/autocomplete/autocomplete-sample-data";

describe("Autocomplete sample helpers", (): void => {
	it("matches ignoring case and accents", (): void => {
		expect(containsQuery("José García", "jose")).toBe(true);
		expect(containsQuery("Alert Dialog", "DIAL")).toBe(true);
		expect(containsQuery("Toast", "dialog")).toBe(false);
	});

	it("builds avatar initials from each word", (): void => {
		expect(initialsOf("Jane Smith")).toBe("JS");
	});
});

/** Types into an autocomplete and opens its suggestions (ArrowDown), as a keyboard user would. */
function typeQuery(input: HTMLElement, query: string): void {
	fireEvent.change(input, { target: { value: query } });
	fireEvent.keyDown(input, { key: "ArrowDown" });
}

describe("Autocomplete gallery example interactions", (): void => {
	installJsdomUiShims();

	it("suggests only the tags matching what was typed", async (): Promise<void> => {
		render(<Autocomplete1Example />, { wrapper: UiKitTestProviders });

		typeQuery(screen.getByPlaceholderText("Search items"), "dialog");

		expect(await screen.findByRole("option", { name: "component: Alert Dialog", hidden: true })).toBeTruthy();
		expect(screen.getByRole("option", { name: "component: Dialog", hidden: true })).toBeTruthy();
		expect(screen.queryByRole("option", { name: "Feature", hidden: true })).toBeNull();
	});

	it("keeps only the teams with a matching person", async (): Promise<void> => {
		render(<Autocomplete8Example />, { wrapper: UiKitTestProviders });

		typeQuery(screen.getByPlaceholderText("e.g. John, Developer, Marketing"), "Designer");

		expect(await screen.findByText("Design Team")).toBeTruthy();
		expect(screen.queryByText("Sales Team")).toBeNull();
	});

	it("reports the simulated search's results, then its failure", async (): Promise<void> => {
		render(<Autocomplete9Example />, { wrapper: UiKitTestProviders });
		const input = screen.getByPlaceholderText("e.g. John Smith, React, San Francisco");

		typeQuery(input, "Kubernetes");
		expect(await screen.findByText(/developers? found$/)).toBeTruthy();

		typeQuery(input, "error");
		expect(await screen.findByText("Failed to fetch developers. Please try again.")).toBeTruthy();
	});

	it("counts a single match in the singular", async (): Promise<void> => {
		render(<Autocomplete9Example />, { wrapper: UiKitTestProviders });

		typeQuery(screen.getByPlaceholderText("e.g. John Smith, React, San Francisco"), "Alex Chen");

		expect(await screen.findByText("1 developer found")).toBeTruthy();
	});

	it("fills the box with the picked person's name", async (): Promise<void> => {
		render(<Autocomplete8Example />, { wrapper: UiKitTestProviders });
		const input = screen.getByPlaceholderText<HTMLInputElement>("e.g. John, Developer, Marketing");

		typeQuery(input, "John Doe");
		fireEvent.click(await screen.findByRole("option", { name: /John Doe/u, hidden: true }));

		await waitFor((): void => {
			expect(input.value).toBe("John Doe");
		});
	});

	it("fills the box with the picked developer's name", async (): Promise<void> => {
		render(<Autocomplete9Example />, { wrapper: UiKitTestProviders });
		const input = screen.getByPlaceholderText<HTMLInputElement>("e.g. John Smith, React, San Francisco");

		typeQuery(input, "Alex Chen");
		fireEvent.click(await screen.findByRole("option", { name: /Alex Chen/u, hidden: true }));

		await waitFor((): void => {
			expect(input.value).toBe("Alex Chen");
		});
	});

	it("submits a known feature, confirms it, and clears the form", async (): Promise<void> => {
		render(
			<>
				<Autocomplete12Example />
				<Toaster />
			</>,
			{ wrapper: UiKitTestProviders },
		);
		const input = screen.getByPlaceholderText<HTMLInputElement>("e.g. feature");

		fireEvent.change(input, { target: { value: "Feature" } });
		fireEvent.click(screen.getByRole("button", { name: "Submit" }));

		expect(await screen.findByText("Your form has successfully submitted with feature: Feature")).toBeTruthy();
		expect(input.value).toBe("");
	});

	it("validates the feature with the shared schema on submit", async (): Promise<void> => {
		render(<Autocomplete12Example />, { wrapper: UiKitTestProviders });

		fireEvent.click(screen.getByRole("button", { name: "Submit" }));

		expect(await screen.findByText("Please select an item.")).toBeTruthy();
	});
});
