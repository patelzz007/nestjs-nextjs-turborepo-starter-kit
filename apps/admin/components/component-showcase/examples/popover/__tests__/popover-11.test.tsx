// @vitest-environment jsdom
// The guided-tour popover steps forward and back through its steps, and each end disables the way past it.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, describe, expect, it } from "vitest";

import { Popover11Example } from "@/components/component-showcase/examples/popover/popover-11";
import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

afterEach((): void => {
	cleanup();
});

describe("Popover11Example", (): void => {
	installJsdomUiShims();

	it("steps forward and back through the tour", (): void => {
		render(<Popover11Example />, { wrapper: UiKitTestProviders });
		act((): void => {
			fireEvent.click(screen.getByRole("button", { expanded: false }));
		});
		const previous = screen.getByRole("button", { name: "Previous step" });
		const next = screen.getByRole("button", { name: "Next step" });
		expect(previous).toHaveProperty("disabled", true);
		const first = previous.closest("[role=dialog]")?.textContent;

		fireEvent.click(next);
		expect(previous).toHaveProperty("disabled", false);
		expect(previous.closest("[role=dialog]")?.textContent).not.toBe(first);

		fireEvent.click(previous);
		expect(previous).toHaveProperty("disabled", true);
		expect(previous.closest("[role=dialog]")?.textContent).toBe(first);
	});
});
