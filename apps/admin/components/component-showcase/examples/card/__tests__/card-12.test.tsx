// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { describe, expect, it } from "vitest";

import { Card12Example } from "@/components/component-showcase/examples/card/card-12";

describe("Card12Example", (): void => {
	it("keeps the sign-in form on the page when it is submitted", (): void => {
		render(<Card12Example />, { wrapper: UiKitTestProviders });
		const form = screen.getByRole("button", { name: "Sign in" }).closest("form");
		if (form === null) {
			throw new Error("the sign-in button sits in a form");
		}

		const submitted = fireEvent.submit(form);

		// fireEvent returns false once the handler has called preventDefault.
		expect(submitted).toBe(false);
	});
});
