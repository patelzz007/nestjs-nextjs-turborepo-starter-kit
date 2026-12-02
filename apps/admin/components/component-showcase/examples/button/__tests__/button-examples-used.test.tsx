// @vitest-environment jsdom
// The button examples with state of their own: the save button ignores a press while it shows "Saved", and the theme
// toggle flips between dark and light both ways.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

import { Button44Example } from "../button-44";
import { Button61Example } from "../button-61";

/** Longer than the example's save delay, shorter than how long "Saved" stays. */
const PAST_SAVE_MS = 2_100;

beforeEach((): void => {
	vi.useFakeTimers();
});

afterEach((): void => {
	cleanup();
	vi.useRealTimers();
});

describe("button examples, used", () => {
	installJsdomUiShims();

	it("saves, then keeps showing Saved when pressed again before it resets", () => {
		render(<Button44Example />, { wrapper: UiKitTestProviders });
		const button = screen.getByRole("button");

		act((): void => {
			fireEvent.click(button);
		});
		expect(button.textContent).toContain("Saving…");
		act((): void => {
			vi.advanceTimersByTime(PAST_SAVE_MS);
		});
		expect(button.textContent).toContain("Saved");

		act((): void => {
			fireEvent.click(button);
		});
		expect(button.textContent).toContain("Saved");
	});

	it("switches to dark mode and back to light", () => {
		render(<Button61Example />, { wrapper: UiKitTestProviders });
		const [first] = screen.getAllByRole("button", { name: /^Switch to (dark|light) mode$/u });
		const startLabel = first?.getAttribute("aria-label");

		act((): void => {
			fireEvent.click(first ?? document.body);
		});
		expect(first?.getAttribute("aria-label")).not.toBe(startLabel);
		act((): void => {
			fireEvent.click(first ?? document.body);
		});
		expect(first?.getAttribute("aria-label")).toBe(startLabel);
	});
});
