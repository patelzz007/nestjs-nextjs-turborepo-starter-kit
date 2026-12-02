// @vitest-environment jsdom
// A phone field with no country chosen: the country button shows a globe and is named for an international number.
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PhoneInput } from "../phone-input";
import { UiKitTestProviders } from "../../testing/ui-kit-test-providers";

/** jsdom has no ResizeObserver; base-ui's popup expects one. */
class ResizeObserverStub {
	public observe(): void {
		return;
	}
	public unobserve(): void {
		return;
	}
	public disconnect(): void {
		return;
	}
}

beforeEach((): void => {
	vi.stubGlobal("ResizeObserver", ResizeObserverStub);
});

afterEach((): void => {
	cleanup();
	vi.unstubAllGlobals();
});

describe("PhoneInput with no country", () => {
	it("names the country button for an international number and shows a globe", (): void => {
		render(<PhoneInput aria-label="Phone number" />, { wrapper: UiKitTestProviders });
		const button = screen.getByRole("combobox", { name: "Country: International" });
		expect(button.querySelector("svg.lucide-globe")).not.toBeNull();
	});
});
