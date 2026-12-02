// @vitest-environment jsdom
// The colour picker swept in each of its shapes — every format's fields, opacity on and off, read only, disabled,
// right to left, the popover panel with swatches — then its fields and input driven from the keyboard: arrows and
// pages step a channel, Alt+ArrowDown opens the popover from the input, an untouched field commits nothing, and Tab
// stays inside the open panel.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { stubResizeObserverForCalendarDropdowns } from "@workspace/ui/testing/calendar-dropdowns";
import { sweepEveryControl } from "@workspace/ui/testing/control-sweep";
import { installDesktopMatchMedia } from "@workspace/ui/testing/desktop-match-media";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
	ColorPicker,
	ColorPickerArea,
	ColorPickerFields,
	ColorPickerInput,
	ColorPickerPanel,
	ColorPickerSlider,
	ColorPickerSwatches,
	ColorPickerSwatchItem,
	type ColorPickerFormat,
} from "../color-picker";

const SWEEP_TIMEOUT_MS = 60_000;
/** What the panel counts as a Tab stop (the panel's own focus trap uses the same rule). */
const TABBABLE = 'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';
const FORMATS: readonly ColorPickerFormat[] = ["hex", "rgb", "hsl", "oklch"];
const FIELD_KEYS: readonly string[] = ["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", "Enter", "Escape"];

function capturePointer(): void {
	// jsdom has no pointer capture
}

function holdsNoPointer(): boolean {
	return false;
}

function noScroll(): void {
	// jsdom has no layout
}

beforeEach((): void => {
	stubResizeObserverForCalendarDropdowns();
	installDesktopMatchMedia();
	for (const name of ["setPointerCapture", "releasePointerCapture"]) {
		Object.defineProperty(Element.prototype, name, { configurable: true, writable: true, value: capturePointer });
	}
	Object.defineProperty(Element.prototype, "hasPointerCapture", { configurable: true, writable: true, value: holdsNoPointer });
	Object.defineProperty(Element.prototype, "scrollIntoView", { configurable: true, writable: true, value: noScroll });
});

afterEach((): void => {
	cleanup();
	vi.unstubAllGlobals();
});

function InlinePicker({ format, ...props }: { readonly format: ColorPickerFormat } & Partial<React.ComponentProps<typeof ColorPicker>>): React.JSX.Element {
	return (
		<ColorPicker aria-label="Brand" defaultValue="#3366ff80" format={format} {...props}>
			<ColorPickerPanel>
				<ColorPickerArea />
				<ColorPickerSlider channel="hue" />
				<ColorPickerSlider channel="lightness" colorSpace="oklch" orientation="vertical" />
				<ColorPickerFields />
				<ColorPickerInput />
				<ColorPickerSwatches>
					<ColorPickerSwatchItem value="#000000" />
					<ColorPickerSwatchItem value="#ffffff" disabled />
					<ColorPickerSwatchItem value="#3366ff" />
				</ColorPickerSwatches>
			</ColorPickerPanel>
		</ColorPicker>
	);
}

describe("ColorPicker swept in each shape", () => {
	beforeEach((): void => {
		vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "requestAnimationFrame", "cancelAnimationFrame"] });
	});

	afterEach((): void => {
		vi.useRealTimers();
	});

	it.each(FORMATS)(
		"drives every control with %s fields and opacity",
		async (format: ColorPickerFormat) => {
			render(<InlinePicker format={format} alpha />, { wrapper: UiKitTestProviders });
			await sweepEveryControl();
			expect(document.querySelector("[data-slot=color-picker-area]")).not.toBeNull();
		},
		SWEEP_TIMEOUT_MS,
	);

	it(
		"drives a read-only, a disabled and a right-to-left picker",
		async () => {
			render(
				<div dir="rtl">
					<InlinePicker format="hsl" readOnly />
					<InlinePicker format="rgb" disabled />
					<InlinePicker format="hex" />
				</div>,
				{ wrapper: UiKitTestProviders },
			);
			await sweepEveryControl();
			expect(screen.getAllByRole("listbox").length).toBe(3);
		},
		SWEEP_TIMEOUT_MS,
	);

	it(
		"drives the default trigger and its popover panel with swatches",
		async () => {
			render(<ColorPicker aria-label="Accent" defaultValue="#22aa88" alpha swatches={["#000000", { value: "#ff0000", label: "Red" }]} />, {
				wrapper: UiKitTestProviders,
			});
			await sweepEveryControl();
			expect(screen.getByRole("button", { name: "Accent" })).toBeTruthy();
		},
		SWEEP_TIMEOUT_MS,
	);
});

describe("ColorPicker fields from the keyboard", () => {
	it.each(FORMATS)("steps every %s field with arrows and pages", (format: ColorPickerFormat) => {
		const onValueChange = vi.fn<(value: string | null) => void>();
		render(<InlinePicker format={format} alpha onValueChange={onValueChange} />, { wrapper: UiKitTestProviders });

		for (const field of screen.getAllByRole("spinbutton")) {
			for (const key of FIELD_KEYS) {
				fireEvent.keyDown(field, { key });
			}
			fireEvent.keyDown(field, { key: "ArrowUp", shiftKey: true });
			fireEvent.blur(field);
		}

		expect(onValueChange).toHaveBeenCalled();
	});

	it("commits nothing for untouched text, empties on a cleared input and opens the popover with Alt+ArrowDown", () => {
		const onValueChange = vi.fn<(value: string | null) => void>();
		render(
			<ColorPicker aria-label="Accent" defaultValue="#22aa88" onValueChange={onValueChange}>
				<ColorPickerInput />
			</ColorPicker>,
			{ wrapper: UiKitTestProviders },
		);
		const input = screen.getByRole("textbox", { name: "Accent" });

		fireEvent.change(input, { target: { value: "#22AA88" } });
		fireEvent.blur(input);
		expect(onValueChange).not.toHaveBeenCalled();
		fireEvent.change(input, { target: { value: " " } });
		fireEvent.blur(input);
		expect(onValueChange).toHaveBeenLastCalledWith(null);

		act((): void => {
			fireEvent.keyDown(input, { key: "ArrowDown", altKey: true });
		});
		expect(screen.getByRole("button", { name: "Open color picker" }).getAttribute("aria-expanded")).toBe("true");
	});

	it("keeps Tab inside the open panel, both ways, and leaves modified Tabs alone", () => {
		render(<ColorPicker aria-label="Accent" defaultValue="#22aa88" defaultOpen alpha />, { wrapper: UiKitTestProviders });
		const panel = screen.getByRole("dialog");
		const tabbables = Array.from(panel.querySelectorAll<HTMLElement>(TABBABLE));
		const first = tabbables.at(0) ?? panel;
		const last = tabbables.at(-1) ?? panel;

		act((): void => {
			last.focus();
		});
		fireEvent.keyDown(last, { key: "Tab" });
		expect(document.activeElement).toBe(first);

		fireEvent.keyDown(first, { key: "Tab", shiftKey: true });
		expect(document.activeElement).toBe(last);

		fireEvent.keyDown(last, { key: "Tab", ctrlKey: true });
		fireEvent.keyDown(last, { key: "a" });
		expect(document.activeElement).toBe(last);
	});
});
