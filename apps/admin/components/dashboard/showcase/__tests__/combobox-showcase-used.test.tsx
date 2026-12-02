// @vitest-environment jsdom
// The combobox showcase's create-new tags: typing an existing tag offers no create row, a new one is created from
// its row, and the tags can be cleared all at once.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Toaster, toastMessage } from "@workspace/ui/components/toast";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, describe, expect, it, vi } from "vitest";

import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";
import { ComboboxShowcase } from "@/components/dashboard/showcase/combobox-showcase";

afterEach((): void => {
	cleanup();
	vi.restoreAllMocks();
});

function pick(option: HTMLElement): void {
	act((): void => {
		fireEvent.pointerDown(option, { pointerType: "mouse" });
		fireEvent.click(option);
	});
}

/** Types into a combobox's field, opening its popup first the way a click on the field does. */
function type(input: HTMLElement, text: string): void {
	act((): void => {
		input.focus();
		fireEvent.click(input);
		fireEvent.keyDown(input, { key: "ArrowDown" });
	});
	act((): void => {
		fireEvent.change(input, { target: { value: text } });
	});
}

describe("ComboboxShowcase grouped teams and capped frameworks", (): void => {
	installJsdomUiShims();

	it("picks frameworks up to the cap and warns at it, and empties the team list chip by chip", (): void => {
		const warned = vi.spyOn(toastMessage, "warning");
		render(<ComboboxShowcase />, { wrapper: UiKitTestProviders });

		const frameworks = screen.getByPlaceholderText("Pick frameworks…");
		type(frameworks, "re");
		pick(screen.getByRole("option", { name: "React" }));
		type(frameworks, "vu");
		pick(screen.getByRole("option", { name: "Vue" }));
		expect(screen.getByText("Selected: react, vue")).toBeTruthy();
		type(frameworks, "sv");
		pick(screen.getByRole("option", { name: "Svelte" }));
		expect(warned).toHaveBeenCalledWith({ title: "Pick at most 2 frameworks" });
		expect(screen.getByText("Selected: react, vue")).toBeTruthy();
		act((): void => {
			fireEvent.keyDown(frameworks, { key: "Escape" });
		});

		for (const team of ["platform", "data"]) {
			fireEvent.click(screen.getByRole("button", { name: new RegExp(`Remove ${team}`, "iu") }));
		}
		expect(screen.getByText(/^Selected: none · cap: 4/u)).toBeTruthy();
	});
});

describe("ComboboxShowcase create-new tags", (): void => {
	installJsdomUiShims();

	it("creates a typed tag once, offers no create row for an existing one, and clears the tags", (): void => {
		render(
			<>
				<ComboboxShowcase />
				<Toaster />
			</>,
			{ wrapper: UiKitTestProviders },
		);
		const tagInput = screen.getByPlaceholderText("Add a tag…");

		type(tagInput, "stable");
		expect(screen.queryByText('Create "stable"')).toBeNull();
		type(tagInput, "beta");
		pick(screen.getByText('Create "beta"'));
		expect(screen.getByText(/Tags: stable, beta/u)).toBeTruthy();

		act((): void => {
			fireEvent.keyDown(tagInput, { key: "Escape" });
		});
		const [clearAll] = screen.getAllByRole("button", { name: /Clear all/iu, hidden: true });
		if (clearAll !== undefined) {
			fireEvent.click(clearAll);
		}
		expect(screen.getByText(/Tags: none/u)).toBeTruthy();
	});
});
