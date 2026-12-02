// @vitest-environment jsdom
// The color picker examples' own handlers, used the way a reader does: the brand form refuses an empty color and
// clears its error once one is typed, the palette generator empties its scale when its base is cleared, and the
// editor toolbar's color menus close again.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, describe, expect, it } from "vitest";

import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

import { badgeStyleFor } from "../color-picker-5";
import { ColorPicker10Example } from "../color-picker-10";
import { previewStyleFor } from "../color-picker-13";
import { ColorPicker14Example } from "../color-picker-14";
import { ColorPicker15Example } from "../color-picker-15";

afterEach((): void => {
	cleanup();
});

/** Types into a picker's text field and leaves it, which is when the field reads what was typed. */
function typeAndLeave(field: HTMLElement, text: string): void {
	act((): void => {
		fireEvent.change(field, { target: { value: text } });
	});
	act((): void => {
		fireEvent.blur(field);
	});
}

describe("color picker style helpers", (): void => {
	it("fills a label badge with the picked colour and a readable ink, and leaves it plain with no colour", (): void => {
		const filled = badgeStyleFor("#22c55e");
		expect(filled.backgroundColor).toBe("#22c55e");
		expect(filled.color).toBeDefined();
		expect(badgeStyleFor(null)).toEqual({ backgroundColor: undefined, color: undefined });
	});

	it("paints the contrast sample with whichever colours are set", (): void => {
		expect(previewStyleFor("#1e3a8a", "#dbeafe")).toEqual({ backgroundColor: "#dbeafe", color: "#1e3a8a" });
		expect(previewStyleFor(null, null)).toEqual({ backgroundColor: undefined, color: undefined });
	});
});

describe("color picker examples, used", (): void => {
	installJsdomUiShims();

	it("refuses an empty brand color, clears the error once one is typed, saves it, and resets", (): void => {
		render(<ColorPicker15Example />, { wrapper: UiKitTestProviders });

		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: "Save" }));
		});
		expect(screen.getByText("Choose a brand color to continue.")).toBeTruthy();

		typeAndLeave(screen.getByPlaceholderText("Type or pick a color"), "#ff0000");
		expect(screen.queryByText("Choose a brand color to continue.")).toBeNull();
		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: "Save" }));
		});
		expect(screen.getByText("Saved #FF0000")).toBeTruthy();

		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: "Reset" }));
		});
		expect(screen.queryByText("Saved #FF0000")).toBeNull();
	});

	it("draws no scale once the base color is cleared", (): void => {
		render(<ColorPicker14Example />, { wrapper: UiKitTestProviders });
		expect(document.querySelectorAll("ol li").length).toBeGreaterThan(0);

		typeAndLeave(screen.getByRole("textbox"), "");
		expect(document.querySelectorAll("ol li")).toHaveLength(0);
	});

	it("opens the text color menu and closes it again", (): void => {
		render(<ColorPicker10Example />, { wrapper: UiKitTestProviders });
		const trigger = screen.getByRole("button", { name: "Text color" });

		act((): void => {
			fireEvent.click(trigger);
		});
		expect(trigger.getAttribute("aria-expanded")).toBe("true");
		act((): void => {
			fireEvent.click(trigger);
		});
		expect(trigger.getAttribute("aria-expanded")).toBe("false");
	});
});
