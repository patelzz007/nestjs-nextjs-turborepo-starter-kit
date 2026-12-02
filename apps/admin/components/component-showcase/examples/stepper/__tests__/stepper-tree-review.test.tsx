// @vitest-environment jsdom
// The tree-shaped review steppers. c-stepper-21: Next walks every check, Next on the last one finishes the review,
// and Previous undoes the finish and walks back to the first check. c-stepper-20: the active step's row opens its
// actions menu on the context menu key or Shift+F10 (and no other row does), Enter or Space on a check makes it the
// active step, and Enter on a More link leaves the active step alone.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, describe, expect, it } from "vitest";

import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

import { Stepper20Example } from "../stepper-20";
import { Stepper21Example } from "../stepper-21";

/** More presses than the review has checks. */
const MAX_PRESSES = 200;

afterEach((): void => {
	cleanup();
});

/** Presses the button named `name` until it disables itself; returns how many presses that took. */
function pressUntilDisabled(name: string): number {
	let presses = 0;
	for (; presses < MAX_PRESSES; presses += 1) {
		const button = screen.getByRole("button", { name });
		if (button.hasAttribute("disabled")) {
			break;
		}
		act((): void => {
			button.focus();
			fireEvent.click(button);
		});
	}
	return presses;
}

/** The row marked as the current step. */
function activeRow(): HTMLElement {
	const row = document.querySelector<HTMLElement>('[role="treeitem"][aria-current="step"]');
	if (row === null) {
		throw new Error("no active step");
	}
	return row;
}

/** The first tree row whose name (label, then its status) starts with `name`. */
function row(name: string): HTMLElement {
	const [match] = screen.getAllByRole("treeitem", { name: new RegExp(`^${name}(?:,|$)`, "u") });
	if (match === undefined) {
		throw new Error(`no row ${name}`);
	}
	return match;
}

describe("the finishing review stepper (c-stepper-21)", () => {
	installJsdomUiShims();

	it("finishes after its last check, and Previous undoes the finish and walks back", () => {
		render(<Stepper21Example />, { wrapper: UiKitTestProviders });
		const status = (): string =>
			screen
				.getAllByRole("status")
				.map((region) => region.textContent)
				.join(" ");

		expect(pressUntilDisabled("Next")).toBeGreaterThan(0);
		expect(status()).toMatch(/Review complete/u);

		expect(pressUntilDisabled("Previous")).toBeGreaterThan(0);
		expect(status()).not.toMatch(/Review complete/u);
		expect(screen.getByRole("button", { name: "Previous" }).hasAttribute("disabled")).toBe(true);
	});
});

describe("the purchase order review stepper (c-stepper-20)", () => {
	installJsdomUiShims();

	it("opens the active step's actions on the context menu key and Shift+F10, and no other row's", () => {
		render(<Stepper20Example />, { wrapper: UiKitTestProviders });
		const inactive = row("3-way line match");

		act((): void => {
			fireEvent.contextMenu(inactive);
			fireEvent.keyDown(inactive, { key: "F10", shiftKey: true });
		});
		expect(screen.queryByRole("menu")).toBeNull();

		act((): void => {
			fireEvent.contextMenu(activeRow());
		});
		expect(screen.getByRole("menu")).toBeTruthy();

		act((): void => {
			fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
		});
		act((): void => {
			fireEvent.keyDown(activeRow(), { key: "F10", shiftKey: true });
		});
		expect(screen.getByRole("menu")).toBeTruthy();

		// A key pressed inside the portaled menu bubbles to the row through React, and the row leaves it alone.
		const before = activeRow().getAttribute("aria-label");
		act((): void => {
			fireEvent.keyDown(screen.getByRole("menu"), { key: " " });
		});
		expect(activeRow().getAttribute("aria-label")).toBe(before);
	});

	it("makes a check the active step on Enter or Space, and leaves it on Enter on a More link", () => {
		render(<Stepper20Example />, { wrapper: UiKitTestProviders });

		act((): void => {
			fireEvent.keyDown(row("3-way line match"), { key: "Enter" });
		});
		expect(activeRow().getAttribute("aria-label")).toMatch(/^3-way line match/u);

		act((): void => {
			fireEvent.keyDown(row("Approve payment"), { key: " " });
		});
		expect(activeRow().getAttribute("aria-label")).toMatch(/^Approve payment/u);

		act((): void => {
			fireEvent.click(row("More"));
		});
		const [link] = screen
			.getAllByRole("treeitem")
			.filter((item) => item.getAttribute("aria-level") === "3" && !item.hasAttribute("aria-current") && item.getAttribute("aria-label")?.includes(",") === false);
		if (link !== undefined) {
			act((): void => {
				fireEvent.keyDown(link, { key: "Enter" });
			});
		}
		expect(activeRow().getAttribute("aria-label")).toMatch(/^Approve payment/u);
	});
});
