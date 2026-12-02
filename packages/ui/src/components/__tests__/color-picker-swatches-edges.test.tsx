// @vitest-environment jsdom
// The swatch list off its common path. Focus on the list itself makes the selected swatch active (or none when
// nothing is selected) and keeps an active swatch that is still there; focus on a swatch is the swatch's own. An arrow
// before the first swatch stays put, and an empty list ignores the arrows. A swatch that is not a colour is named by
// its text and cannot be picked. A swatch on its own, outside a list, still picks its colour.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { stubResizeObserverForCalendarDropdowns } from "@workspace/ui/testing/calendar-dropdowns";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ColorPicker, ColorPickerSwatches, ColorPickerSwatchItem } from "../color-picker";

beforeEach((): void => {
	stubResizeObserverForCalendarDropdowns();
	Object.defineProperty(Element.prototype, "scrollIntoView", { configurable: true, value: vi.fn() });
});

afterEach((): void => {
	cleanup();
	vi.restoreAllMocks();
	Reflect.deleteProperty(Element.prototype, "scrollIntoView");
});

function activeOption(): string | null {
	return screen.getByRole("listbox").getAttribute("aria-activedescendant");
}

describe("ColorPickerSwatches edges", () => {
	it("makes nothing active on focus when nothing is selected, and stays put before the first swatch", (): void => {
		const onValueChange = vi.fn<(value: string | null) => void>();
		render(
			<ColorPicker onValueChange={onValueChange}>
				<ColorPickerSwatches colors={["#ff0000", "#00ff00"]} />
			</ColorPicker>,
			{ wrapper: UiKitTestProviders },
		);
		const listbox = screen.getByRole("listbox");
		fireEvent.focus(listbox);
		expect(activeOption()).toBeNull();
		fireEvent.keyDown(listbox, { key: "Home" });
		const first = activeOption();
		fireEvent.keyDown(listbox, { key: "ArrowLeft" });
		expect(activeOption()).toBe(first);
		fireEvent.focus(listbox);
		expect(activeOption()).toBe(first);
		const [option] = screen.getAllByRole("option");
		if (option === undefined) {
			throw new Error("no swatch");
		}
		fireEvent.focus(option);
		expect(activeOption()).toBe(first);
		expect(onValueChange).not.toHaveBeenCalled();
	});

	it("makes the selected swatch active on focus", (): void => {
		render(
			<ColorPicker defaultValue="#00ff00">
				<ColorPickerSwatches colors={["#ff0000", "#00ff00"]} />
			</ColorPicker>,
			{ wrapper: UiKitTestProviders },
		);
		fireEvent.focus(screen.getByRole("listbox"));
		expect(activeOption()).toBe(screen.getByRole("option", { selected: true }).id);
	});

	it("ignores the arrows in an empty list", (): void => {
		render(
			<ColorPicker>
				<ColorPickerSwatches colors={[]} />
			</ColorPicker>,
			{ wrapper: UiKitTestProviders },
		);
		fireEvent.keyDown(screen.getByRole("listbox"), { key: "ArrowRight" });
		expect(activeOption()).toBeNull();
	});

	it("names a swatch that is not a colour by its text and never picks it; a lone swatch picks its colour", (): void => {
		const onValueChange = vi.fn<(value: string | null) => void>();
		render(
			<ColorPicker onValueChange={onValueChange}>
				<ColorPickerSwatchItem value="not-a-colour" />
				<ColorPickerSwatchItem value="#0000ff" label="Blue" />
			</ColorPicker>,
			{ wrapper: UiKitTestProviders },
		);
		const broken = screen.getByRole("option", { name: "not-a-colour" });
		expect(broken.getAttribute("aria-disabled")).toBe("true");
		fireEvent.click(broken);
		expect(onValueChange).not.toHaveBeenCalled();
		fireEvent.click(screen.getByRole("option", { name: "Blue" }));
		expect(onValueChange).toHaveBeenCalledWith("#0000ff");
	});
});
