// @vitest-environment jsdom
// The form-field cascader (c-cascader-12): a picked topic is submitted under the field's `name`, and the page names
// what the form sent.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, describe, expect, it } from "vitest";

import { Cascader12Example } from "@/components/component-showcase/examples/cascader/cascader-12";
import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

afterEach((): void => {
	cleanup();
});

/** Presses a row the way base-ui commits: a pointer press, then the click. */
function press(row: HTMLElement): void {
	act((): void => {
		fireEvent.pointerDown(row, { pointerType: "mouse" });
		fireEvent.click(row);
	});
}

describe("Cascader12Example", () => {
	installJsdomUiShims();

	it("submits the picked topic under the field's name", () => {
		render(<Cascader12Example />, { wrapper: UiKitTestProviders });
		expect(screen.queryByText(/Submitted/u)).toBeNull();

		act((): void => {
			fireEvent.click(screen.getByRole("combobox", { name: "What do you need help with?" }));
		});
		press(screen.getByRole("option", { name: /Billing/u }));
		press(screen.getByRole("option", { name: /Refund request/u }));
		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: "Submit request" }));
		});

		expect(screen.getByText("topic=billing.refund")).toBeTruthy();
	});
});
