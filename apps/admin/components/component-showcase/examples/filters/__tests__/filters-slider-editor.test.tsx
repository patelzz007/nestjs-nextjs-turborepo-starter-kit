// @vitest-environment jsdom
// The slider value editor example (c-filters-6): a range rule's editor moves both thumbs with the arrow keys, Enter
// on the slider applies the band, and Escape on it closes the editor without touching the rule.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, describe, expect, it } from "vitest";

import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

import { Filters6Example } from "../filters-6";

afterEach((): void => {
	cleanup();
});

/** The editor's slider thumbs (range inputs, which the slider keeps out of the accessibility tree's roles here). */
function thumbs(): HTMLInputElement[] {
	return [...document.querySelectorAll<HTMLInputElement>('[data-slot="slider"] input[type="range"]')];
}

/** Opens the value editor of the seeded "score between 30 and 70" rule. */
function openScoreEditor(): void {
	act((): void => {
		fireEvent.click(screen.getByRole("button", { name: /30.*70/u }));
	});
}

describe("the slider value editor", () => {
	installJsdomUiShims();

	it("moves the band with the arrow keys and applies it on Enter", () => {
		render(<Filters6Example />, { wrapper: UiKitTestProviders });
		openScoreEditor();

		const [from] = thumbs();
		if (from === undefined) {
			throw new Error("no slider");
		}
		act((): void => {
			fireEvent.keyDown(from, { key: "ArrowRight" });
		});
		act((): void => {
			fireEvent.keyDown(from, { key: "Enter" });
		});

		expect(screen.getByRole("button", { name: "31 to 70" }).getAttribute("aria-expanded")).toBe("false");
	});

	it("closes on Escape and keeps the rule as it was", () => {
		render(<Filters6Example />, { wrapper: UiKitTestProviders });
		openScoreEditor();

		const [from] = thumbs();
		if (from === undefined) {
			throw new Error("no slider");
		}
		act((): void => {
			fireEvent.keyDown(from, { key: "ArrowRight" });
		});
		act((): void => {
			fireEvent.keyDown(from, { key: "Tab" });
			fireEvent.keyDown(from, { key: "Escape" });
		});

		expect(screen.getByRole("button", { name: "30 to 70" }).getAttribute("aria-expanded")).toBe("false");
	});
});
