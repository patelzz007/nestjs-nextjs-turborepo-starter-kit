// @vitest-environment jsdom
// The slider examples driven from the keyboard and their number field: the colour temperature names each band as
// the thumb crosses it, and the opacity field ignores a number outside its range.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, describe, expect, it } from "vitest";

import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

import { Slider7Example } from "../slider-7";
import { Slider8Example } from "../slider-8";

/** base-ui keeps an unmeasured thumb hidden, so the range input is queried with hidden elements included. */
const INCLUDE_UNMEASURED = { hidden: true };

afterEach((): void => {
	cleanup();
});

describe("slider examples, used", () => {
	installJsdomUiShims();

	it("names the colour temperature band the thumb is in", () => {
		render(<Slider8Example />, { wrapper: UiKitTestProviders });
		const slider = screen.getByRole("slider", INCLUDE_UNMEASURED);
		expect(screen.getByText(/4500K · Neutral/u)).toBeTruthy();

		fireEvent.keyDown(slider, { key: "Home" });
		expect(screen.getByText(/2700K · Warm/u)).toBeTruthy();

		fireEvent.keyDown(slider, { key: "End" });
		expect(screen.getByText(/6500K · Cool/u)).toBeTruthy();

		// 6500 - 10 steps of 100 = 5500, the top of the daylight band.
		for (let step = 0; step < 10; step += 1) {
			fireEvent.keyDown(slider, { key: "ArrowLeft" });
		}
		expect(screen.getByText(/5500K · Daylight/u)).toBeTruthy();
	});

	it("takes an opacity typed in range, and ignores one outside it", () => {
		render(<Slider7Example />, { wrapper: UiKitTestProviders });
		const field = screen.getByRole("spinbutton", { name: "Opacity" });

		fireEvent.change(field, { target: { value: "80" } });
		expect(screen.getByRole("slider", INCLUDE_UNMEASURED)).toHaveProperty("value", "80");

		fireEvent.change(field, { target: { value: "180" } });
		expect(screen.getByRole("slider", INCLUDE_UNMEASURED)).toHaveProperty("value", "80");
	});
});
