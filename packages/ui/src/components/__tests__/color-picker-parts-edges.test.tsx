// @vitest-environment jsdom
// The colour picker's parts off their default path. A trigger with its own children and an outside label keeps the
// label and the button's text, and a consumer key handler that prevents the default stops the copy shortcut. A panel
// with its own children keeps them; Tab only wraps at its ends. The typed field leaves an unchanged value alone, gives
// way to a consumer key handler, and asks the browser for colours only it can resolve (and refuses CSS-wide keywords
// and colours that only inherit).
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { stubResizeObserverForCalendarDropdowns } from "@workspace/ui/testing/calendar-dropdowns";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ColorPicker, ColorPickerContent, ColorPickerInput, ColorPickerTrigger } from "../color-picker";

const BROWSER_RESOLVED = "rgb(10, 20, 30)";
const OTHER_RESOLVED = "rgb(40, 50, 60)";

beforeEach((): void => {
	stubResizeObserverForCalendarDropdowns();
});

afterEach((): void => {
	cleanup();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

function preventDefault(event: React.SyntheticEvent): void {
	event.preventDefault();
}

function supportsEverything(): boolean {
	return true;
}

/** The browser's computed colour for a probe: the same under both parents, or one per parent (an inherited colour). */
function stubComputedColors(colors: readonly string[]): void {
	let call = 0;
	vi.spyOn(window, "getComputedStyle").mockImplementation((): CSSStyleDeclaration => {
		const { style } = document.createElement("div");
		style.color = colors[call % colors.length] ?? "";
		call += 1;
		return style;
	});
}

function renderInput(onValueChange: (value: string | null) => void, onKeyDown?: (event: React.KeyboardEvent<HTMLInputElement>) => void): HTMLElement {
	render(
		<ColorPicker aria-label="Colour" defaultValue="#ffffff" onValueChange={onValueChange}>
			<ColorPickerInput onKeyDown={onKeyDown} />
		</ColorPicker>,
		{ wrapper: UiKitTestProviders },
	);
	return screen.getByRole("textbox", { name: "Colour" });
}

describe("ColorPicker parts", () => {
	it("keeps a custom trigger's text and outside label, and a custom panel's children; Tab wraps only at the ends", (): void => {
		render(
			<>
				<span id="outside-label">Brand</span>
				<ColorPicker aria-labelledby="outside-label" defaultValue="#ff0000">
					<ColorPickerTrigger onKeyDown={preventDefault}>Pick a colour</ColorPickerTrigger>
					<ColorPickerContent>
						<button type="button">First</button>
						<button type="button">Middle</button>
						<button type="button">Last</button>
					</ColorPickerContent>
				</ColorPicker>
			</>,
			{ wrapper: UiKitTestProviders },
		);
		const trigger = screen.getByRole("button", { name: "Brand Pick a colour" });
		expect(trigger.className).not.toContain("justify-start");
		fireEvent.keyDown(trigger, { key: "c", ctrlKey: true });
		act((): void => {
			fireEvent.click(trigger);
		});
		const dialog = screen.getByRole("dialog");
		expect(dialog.getAttribute("aria-labelledby")).toBe("outside-label");
		expect(dialog.getAttribute("aria-label")).toBeNull();
		const middle = screen.getByRole("button", { name: "Middle" });
		middle.focus();
		fireEvent.keyDown(middle, { key: "Tab" });
		fireEvent.keyDown(middle, { key: "Tab", shiftKey: true });
		expect(document.activeElement).toBe(middle);
	});

	it("names an unlabelled panel with the kit's panel label", (): void => {
		render(
			<ColorPicker>
				<ColorPickerTrigger />
				<ColorPickerContent />
			</ColorPicker>,
			{ wrapper: UiKitTestProviders },
		);
		act((): void => {
			fireEvent.click(screen.getByRole("button"));
		});
		expect(screen.getByRole("dialog").getAttribute("aria-label")).toBe("Choose color");
	});

	it("leaves an unchanged value alone and gives way to a consumer key handler", (): void => {
		const onValueChange = vi.fn<(value: string | null) => void>();
		const input = renderInput(onValueChange, preventDefault);
		fireEvent.change(input, { target: { value: "#FFFFFF" } });
		fireEvent.blur(input);
		fireEvent.change(input, { target: { value: "#000000" } });
		fireEvent.keyDown(input, { key: "Enter" });
		expect(onValueChange).not.toHaveBeenCalled();
	});

	it("asks the browser for a colour only it can resolve", (): void => {
		vi.stubGlobal("CSS", { supports: supportsEverything });
		stubComputedColors([BROWSER_RESOLVED]);
		const onValueChange = vi.fn<(value: string | null) => void>();
		const input = renderInput(onValueChange);
		fireEvent.change(input, { target: { value: "color-mix(in srgb, red, blue)" } });
		fireEvent.blur(input);
		expect(onValueChange).toHaveBeenCalledWith("#0a141e");
	});

	it("refuses a CSS-wide keyword and a colour that only inherits", (): void => {
		vi.stubGlobal("CSS", { supports: supportsEverything });
		stubComputedColors([BROWSER_RESOLVED, OTHER_RESOLVED]);
		const onValueChange = vi.fn<(value: string | null) => void>();
		const input = renderInput(onValueChange);
		fireEvent.change(input, { target: { value: "inherit" } });
		fireEvent.blur(input);
		fireEvent.change(input, { target: { value: "light-dark(red, blue)" } });
		fireEvent.blur(input);
		expect(onValueChange).not.toHaveBeenCalled();
	});
});
