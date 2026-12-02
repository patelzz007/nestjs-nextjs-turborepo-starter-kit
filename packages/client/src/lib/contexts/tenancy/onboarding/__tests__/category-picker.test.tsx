// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { MerchantBusinessCategory } from "@workspace/shared";
import { afterEach, describe, expect, it, vi } from "vitest";

import { MerchantCategoryPicker } from "../category-picker";

afterEach((): void => {
	cleanup();
});

describe("MerchantCategoryPicker", () => {
	it("marks the chosen category and picks another", () => {
		const onChange = vi.fn<(value: MerchantBusinessCategory) => void>();
		render(<MerchantCategoryPicker value="cafe" onChange={onChange} />);

		const radios = screen.getAllByRole("radio");
		expect(radios.filter((radio: HTMLElement) => radio.getAttribute("aria-checked") === "true")).toHaveLength(1);
		const other = radios.find((radio: HTMLElement) => radio.getAttribute("aria-checked") === "false");
		if (other === undefined) {
			throw new Error("Only one category");
		}
		fireEvent.click(other);

		expect(onChange).toHaveBeenCalledTimes(1);
	});

	it("takes no pick while disabled, and looks it", () => {
		const onChange = vi.fn<(value: MerchantBusinessCategory) => void>();
		render(<MerchantCategoryPicker value="cafe" onChange={onChange} disabled />);

		for (const radio of screen.getAllByRole<HTMLButtonElement>("radio")) {
			expect(radio.disabled).toBe(true);
			expect(radio.className).toContain("opacity-60");
			fireEvent.click(radio);
		}
		expect(onChange).not.toHaveBeenCalled();
	});
});
