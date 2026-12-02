// @vitest-environment jsdom
// The select showcase's own handlers, used the way a reader does: clearing the language, creating a role from the
// empty list's call to action, removing a team chip and clearing every team, and filling and saving the form card.
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Toaster } from "@workspace/ui/components/toast";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, describe, expect, it } from "vitest";

import { SelectShowcase } from "@/components/dashboard/showcase/select-showcase";
import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

afterEach((): void => {
	cleanup();
});

function renderShowcase(): void {
	render(
		<>
			<SelectShowcase />
			<Toaster />
		</>,
		{ wrapper: UiKitTestProviders },
	);
}

function slots(slot: string): HTMLElement[] {
	return Array.from(document.querySelectorAll<HTMLElement>(`[data-slot=${slot}]`));
}

function firstSlot(slot: string): HTMLElement {
	const [found] = slots(slot);
	if (found === undefined) {
		throw new Error(`no ${slot}`);
	}
	return found;
}

function lastSlot(slot: string): HTMLElement {
	const found = slots(slot).at(-1);
	if (found === undefined) {
		throw new Error(`no ${slot}`);
	}
	return found;
}

function openTrigger(trigger: HTMLElement): void {
	act((): void => {
		fireEvent.click(trigger);
	});
}

function pickOption(name: string): void {
	const option = screen.getByRole("option", { name: new RegExp(`^${name}`, "u") });
	act((): void => {
		fireEvent.pointerDown(option, { pointerType: "mouse" });
		fireEvent.click(option);
	});
}

function closePopup(): void {
	act((): void => {
		fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
	});
}

describe("SelectShowcase handlers", (): void => {
	installJsdomUiShims();

	it("clears the language, removes a team chip, and clears every team", (): void => {
		renderShowcase();
		expect(screen.getByText(/value stored:/u).textContent).toContain("ts");

		act((): void => {
			fireEvent.click(firstSlot("select-clear"));
		});
		expect(screen.getByText(/value stored:/u).textContent).toContain("—");

		act((): void => {
			fireEvent.click(firstSlot("select-chip-remove"));
		});
		expect(screen.getByText(/chips beyond 2 collapse/u).textContent).toContain("Selected: Data");

		act((): void => {
			fireEvent.click(firstSlot("select-clear-all"));
		});
		expect(screen.getByText(/chips beyond 2 collapse/u).textContent).toContain("Selected: none");
	});

	it("creates a role from the empty list's call to action", async (): Promise<void> => {
		renderShowcase();
		openTrigger(screen.getByText("Assign a role…"));

		// The new role's item registers with the list after the click's own render: let that settle too.
		await act(async (): Promise<void> => {
			fireEvent.click(screen.getByRole("button", { name: "Create role", hidden: true }));
			await Promise.resolve();
		});

		expect(screen.getAllByText(/Created a custom role/u).length).toBeGreaterThan(0);
		expect(screen.getAllByText("Custom role").length).toBeGreaterThan(0);
	});

	it("fills, edits and saves the form card, which then resets", async (): Promise<void> => {
		renderShowcase();

		openTrigger(screen.getByRole("combobox", { name: "Language" }));
		pickOption("Go");
		// The form's own clear puts the schema's empty default back, and the min-length error with it.
		act((): void => {
			fireEvent.click(lastSlot("select-clear"));
		});
		await waitFor((): void => {
			expect(screen.getByText("Pick a language")).toBeTruthy();
		});
		openTrigger(screen.getByRole("combobox", { name: "Language" }));
		pickOption("Rust");

		openTrigger(screen.getByRole("combobox", { name: "Teams" }));
		pickOption("Growth");
		pickOption("Design");
		pickOption("Support");
		closePopup();

		// A chip removed and the rest cleared, then two teams picked again.
		act((): void => {
			fireEvent.click(lastSlot("select-chip-remove"));
		});
		act((): void => {
			fireEvent.click(lastSlot("select-clear-all"));
		});
		await waitFor((): void => {
			expect(screen.getByText("Pick at least 2 teams")).toBeTruthy();
		});
		openTrigger(screen.getByRole("combobox", { name: "Teams" }));
		pickOption("Growth");
		pickOption("Design");
		closePopup();

		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: "Save assignment" }));
		});

		await waitFor((): void => {
			expect(screen.getByText("Saved: rs · growth, design")).toBeTruthy();
		});
	});
});
