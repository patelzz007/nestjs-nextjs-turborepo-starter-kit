// @vitest-environment jsdom
// Time picker example 12, a required delivery time in a form. Submitting with no time shows the error; picking a time
// clears it, and submitting books it; clearing the picker leaves the error to the next submit; Reset empties the form.
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";
import { TimePicker12Example } from "@/components/component-showcase/examples/time-picker/time-picker-12";

const ERROR = "Choose a delivery time to continue.";

beforeEach((): void => {
	installJsdomUiShims();
});

afterEach((): void => {
	cleanup();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

function click(element: HTMLElement): void {
	act((): void => {
		fireEvent.pointerDown(element, { button: 0, pointerType: "mouse" });
		fireEvent.click(element);
	});
}

function submit(): void {
	click(screen.getByRole("button", { name: "Submit" }));
}

function pickNine(): void {
	click(screen.getByRole("button", { name: /Delivery time/u }));
	const [hours] = screen.getAllByRole("listbox");
	if (hours === undefined) {
		throw new Error("no hour column");
	}
	click(within(hours).getByRole("option", { name: "09" }));
}

describe("TimePicker12Example", () => {
	it("errors on an empty submit, clears on a pick, books on submit, and resets", () => {
		render(<TimePicker12Example />, { wrapper: UiKitTestProviders });

		submit();
		expect(screen.getByText(ERROR)).not.toBeNull();

		pickNine();
		expect(screen.queryByText(ERROR)).toBeNull();
		submit();
		expect(screen.getByRole("status").textContent).toMatch(/^Delivery booked for 09:/u);

		click(screen.getByRole("button", { name: /Delivery time/u }));
		click(screen.getByRole("button", { name: "Clear" }));
		expect(screen.queryByText(ERROR)).toBeNull();
		submit();
		expect(screen.getByText(ERROR)).not.toBeNull();

		click(screen.getByRole("button", { name: "Reset" }));
		expect(screen.queryByText(ERROR)).toBeNull();
		expect(screen.getByRole("status").textContent).toBe("");
	});
});
