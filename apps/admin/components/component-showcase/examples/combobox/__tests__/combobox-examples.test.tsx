// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { toastMessage } from "@workspace/ui/components/toast";
import { describe, expect, it, vi } from "vitest";

import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";
import { Combobox1Example } from "@/components/component-showcase/examples/combobox/combobox-1";
import { Combobox11Example } from "@/components/component-showcase/examples/combobox/combobox-11";
import { Combobox12Example } from "@/components/component-showcase/examples/combobox/combobox-12";
import { Combobox17Example } from "@/components/component-showcase/examples/combobox/combobox-17";

function optionTexts(): string[] {
	return screen.queryAllByRole("option").map((option: HTMLElement): string => option.textContent);
}

describe("Combobox example interactions", (): void => {
	installJsdomUiShims();

	it("filters the framework list as you type and fills the input with the picked option", (): void => {
		render(<Combobox1Example />, { wrapper: UiKitTestProviders });
		const input = screen.getByPlaceholderText("Select a framework");

		act((): void => {
			fireEvent.keyDown(input, { key: "ArrowDown" });
		});
		expect(optionTexts()).toEqual(["Next.js", "SvelteKit", "Nuxt.js", "Remix", "Astro"]);

		act((): void => {
			fireEvent.change(input, { target: { value: "rem" } });
		});
		expect(optionTexts()).toEqual(["Remix"]);

		act((): void => {
			fireEvent.click(screen.getByRole("option", { name: "Remix" }));
		});
		expect(input).toHaveProperty("value", "Remix");
	});

	it("submits the picked framework with the form and confirms it in a toast", (): void => {
		const success = vi.spyOn(toastMessage, "success");
		render(<Combobox11Example />, { wrapper: UiKitTestProviders });
		const input = screen.getByRole("combobox", { name: "Framework" });

		act((): void => {
			fireEvent.keyDown(input, { key: "ArrowDown" });
		});
		act((): void => {
			fireEvent.click(screen.getByRole("option", { name: "Astro" }));
		});
		fireEvent.click(screen.getByRole("button", { name: "Submit" }));

		expect(success).toHaveBeenCalledWith({ title: "You selected Astro as your framework." });
		success.mockRestore();
	});

	it("closes the framework dialog from both Confirm and Cancel", async (): Promise<void> => {
		render(<Combobox17Example />, { wrapper: UiKitTestProviders });

		fireEvent.click(screen.getByRole("button", { name: "Open Dialog" }));
		act((): void => {
			fireEvent.keyDown(screen.getByPlaceholderText("Select a framework"), { key: "ArrowDown" });
		});
		act((): void => {
			fireEvent.click(screen.getByRole("option", { name: "Remix" }));
		});
		expect(screen.getByPlaceholderText("Select a framework")).toHaveProperty("value", "Remix");
		fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
		await waitFor((): void => {
			expect(screen.queryByRole("dialog", { name: "Select Framework" })).toBeNull();
		});

		fireEvent.click(screen.getByRole("button", { name: "Open Dialog" }));
		fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
		await waitFor((): void => {
			expect(screen.queryByRole("dialog", { name: "Select Framework" })).toBeNull();
		});
	});

	it("removes a chip from the controlled multi-select", (): void => {
		const { container } = render(<Combobox12Example />, { wrapper: UiKitTestProviders });
		const chips = (): HTMLElement[] => Array.from(container.querySelectorAll<HTMLElement>('[data-slot="combobox-chip"]'));
		expect(chips().map((chip: HTMLElement): string => chip.textContent)).toEqual(["Next.js"]);

		const [chip] = chips();
		if (chip === undefined) {
			throw new Error("Expected the initial Next.js chip");
		}
		act((): void => {
			fireEvent.click(within(chip).getByRole("button"));
		});
		expect(chips()).toHaveLength(0);
	});
});
