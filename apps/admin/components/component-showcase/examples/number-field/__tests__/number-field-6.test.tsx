// @vitest-environment jsdom
// The amount form submits a valid amount, confirms it in a toast, and starts over from the default.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Toaster } from "@workspace/ui/components/toast";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, describe, expect, it } from "vitest";

import { NumberField6Example } from "@/components/component-showcase/examples/number-field/number-field-6";
import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

afterEach((): void => {
	cleanup();
});

describe("NumberField6Example", (): void => {
	installJsdomUiShims();

	it("submits a valid amount and confirms it", async (): Promise<void> => {
		render(
			<>
				<NumberField6Example />
				<Toaster />
			</>,
			{ wrapper: UiKitTestProviders },
		);
		const amount = screen.getByLabelText("Amount");

		act((): void => {
			fireEvent.change(amount, { target: { value: "20" } });
			fireEvent.blur(amount);
		});
		await act(async (): Promise<void> => {
			fireEvent.click(screen.getByRole("button", { name: "Submit" }));
			await Promise.resolve();
		});

		expect(await screen.findByText(/successfully submitted with amount: 20/u)).toBeTruthy();
	});
});
