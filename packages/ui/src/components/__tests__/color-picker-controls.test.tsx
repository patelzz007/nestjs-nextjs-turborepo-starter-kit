// @vitest-environment jsdom
// The picker's controls and actions on their own: the eye dropper samples a colour (keeping opacity), shrugs off
// Escape and is absent where the browser has none; copy confirms; clear empties; a consumer's onClick or onKeyDown
// that prevents the default wins; vertical and chroma sliders, the area and the wheel answer every key, a read-only
// picker ignores them, and a wheel with content draws it in its hole.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { stubResizeObserverForCalendarDropdowns } from "@workspace/ui/testing/calendar-dropdowns";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ColorPicker, ColorPickerArea, ColorPickerClear, ColorPickerCopy, ColorPickerEyeDropper, ColorPickerSlider, ColorPickerWheel } from "../color-picker";

const EVERY_KEY: readonly string[] = ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "PageUp", "PageDown", "Home", "End", "a"];

let nextSample: () => Promise<{ readonly sRGBHex: string }> = sampleRed;

function sampleRed(): Promise<{ readonly sRGBHex: string }> {
	return Promise.resolve({ sRGBHex: "#ff0000" });
}

function sampleNonsense(): Promise<{ readonly sRGBHex: string }> {
	return Promise.resolve({ sRGBHex: "not a colour" });
}

function sampleCancelled(): Promise<{ readonly sRGBHex: string }> {
	return Promise.reject(new DOMException("The user cancelled", "AbortError"));
}

class StubEyeDropper {
	public open(): Promise<{ readonly sRGBHex: string }> {
		return nextSample();
	}
}

function writeNothing(): Promise<void> {
	return Promise.resolve();
}

function preventIt(event: { preventDefault: () => void }): void {
	event.preventDefault();
}

/** jsdom has no pointer capture; the drag hook captures the pointer it follows. */
function capturePointer(): void {
	// nothing to capture without a real pointer
}

function holdsNoPointer(): boolean {
	return false;
}

beforeEach((): void => {
	stubResizeObserverForCalendarDropdowns();
	for (const name of ["setPointerCapture", "releasePointerCapture"]) {
		Object.defineProperty(Element.prototype, name, { configurable: true, writable: true, value: capturePointer });
	}
	Object.defineProperty(Element.prototype, "hasPointerCapture", { configurable: true, writable: true, value: holdsNoPointer });
	Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: writeNothing } });
});

afterEach((): void => {
	cleanup();
	vi.unstubAllGlobals();
	Reflect.deleteProperty(navigator, "clipboard");
	nextSample = sampleRed;
});

async function flush(): Promise<void> {
	await act(async (): Promise<void> => {
		await Promise.resolve();
	});
}

function slot(name: string): HTMLElement {
	return document.querySelector<HTMLElement>(`[data-slot=${name}]`) ?? document.body;
}

describe("ColorPicker actions", () => {
	it("samples a colour with the eye dropper, keeping the opacity, and ignores a cancel or an unreadable sample", async () => {
		vi.stubGlobal("EyeDropper", StubEyeDropper);
		const onValueChange = vi.fn<(value: string | null) => void>();
		render(
			<ColorPicker aria-label="Colour" defaultValue="#0000ff80" alpha format="hex" onValueChange={onValueChange}>
				<ColorPickerEyeDropper />
				<ColorPickerEyeDropper onClick={preventIt}>Blocked</ColorPickerEyeDropper>
			</ColorPicker>,
			{ wrapper: UiKitTestProviders },
		);

		fireEvent.click(slot("color-picker-eye-dropper"));
		await flush();
		expect(onValueChange).toHaveBeenLastCalledWith("#ff000080");

		onValueChange.mockClear();
		nextSample = sampleCancelled;
		fireEvent.click(slot("color-picker-eye-dropper"));
		await flush();
		nextSample = sampleNonsense;
		fireEvent.click(slot("color-picker-eye-dropper"));
		await flush();
		fireEvent.click(screen.getByText("Blocked"));
		await flush();
		expect(onValueChange).not.toHaveBeenCalled();
	});

	it("renders no eye dropper where the browser has none", () => {
		render(
			<ColorPicker aria-label="Colour" defaultValue="#0000ff">
				<ColorPickerEyeDropper />
			</ColorPicker>,
			{ wrapper: UiKitTestProviders },
		);

		expect(document.querySelector("[data-slot=color-picker-eye-dropper]")).toBeNull();
	});

	it("copies and confirms, clears, and lets a consumer's onClick stop either", async () => {
		const onValueChange = vi.fn<(value: string | null) => void>();
		render(
			<ColorPicker aria-label="Colour" defaultValue="#0000ff" onValueChange={onValueChange}>
				<ColorPickerCopy format="rgb" />
				<ColorPickerCopy onClick={preventIt}>Copy blocked</ColorPickerCopy>
				<ColorPickerClear onClick={preventIt}>Clear blocked</ColorPickerClear>
				<ColorPickerClear>Clear it</ColorPickerClear>
			</ColorPicker>,
			{ wrapper: UiKitTestProviders },
		);

		fireEvent.click(screen.getByText("Copy blocked"));
		fireEvent.click(screen.getByText("Clear blocked"));
		expect(onValueChange).not.toHaveBeenCalled();

		fireEvent.click(slot("color-picker-copy"));
		await flush();
		expect(slot("color-picker-copy").dataset.copied).toBe("");

		fireEvent.click(screen.getByText("Clear it"));
		expect(onValueChange).toHaveBeenLastCalledWith(null);
	});
});

describe("ColorPicker controls from the keyboard", () => {
	it("moves a vertical slider, a chroma slider, the area and the wheel with every key", () => {
		const onValueChange = vi.fn<(value: string | null) => void>();
		render(
			<ColorPicker aria-label="Colour" defaultValue="#3366ff" onValueChange={onValueChange}>
				<ColorPickerArea />
				<ColorPickerSlider channel="hue" orientation="vertical" />
				<ColorPickerSlider channel="chroma" />
				<ColorPickerWheel>
					<span>Centre</span>
				</ColorPickerWheel>
			</ColorPicker>,
			{ wrapper: UiKitTestProviders },
		);

		for (const control of screen.getAllByRole("slider")) {
			for (const key of EVERY_KEY) {
				fireEvent.keyDown(control, { key });
			}
		}

		expect(screen.getByText("Centre")).toBeTruthy();
		expect(onValueChange).toHaveBeenCalled();
	});

	it("ignores keys when read-only or when a consumer's onKeyDown prevents the default", () => {
		const onValueChange = vi.fn<(value: string | null) => void>();
		const { rerender } = render(
			<ColorPicker aria-label="Colour" defaultValue="#3366ff" readOnly onValueChange={onValueChange}>
				<ColorPickerArea />
				<ColorPickerSlider channel="hue" />
				<ColorPickerWheel />
			</ColorPicker>,
			{ wrapper: UiKitTestProviders },
		);
		const press = (): void => {
			for (const control of screen.getAllByRole("slider")) {
				fireEvent.keyDown(control, { key: "ArrowRight" });
			}
		};
		press();

		rerender(
			<ColorPicker aria-label="Colour" defaultValue="#3366ff" onValueChange={onValueChange}>
				<ColorPickerArea onKeyDown={preventIt} />
				<ColorPickerSlider channel="hue" onKeyDown={preventIt} />
				<ColorPickerWheel />
			</ColorPicker>,
		);
		for (const control of screen.getAllByRole("slider").slice(0, 2)) {
			fireEvent.keyDown(control, { key: "ArrowRight" });
		}

		expect(onValueChange).not.toHaveBeenCalled();
	});

	it("starts a wheel drag on the ring, not in the hole", () => {
		const onValueChange = vi.fn<(value: string | null) => void>();
		render(
			<ColorPicker aria-label="Colour" defaultValue="#3366ff" onValueChange={onValueChange}>
				<ColorPickerWheel />
			</ColorPicker>,
			{ wrapper: UiKitTestProviders },
		);
		const track = slot("color-picker-wheel-track");
		const thumb = slot("color-picker-wheel-thumb");
		vi.spyOn(track, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 200, 200));
		vi.spyOn(thumb, "getBoundingClientRect").mockReturnValue(new DOMRect(95, 0, 10, 10));

		fireEvent.pointerDown(track, { pointerId: 1, button: 0, clientX: 100, clientY: 100 });
		expect(track.dataset.dragging).toBeUndefined();
		fireEvent.pointerDown(track, { pointerId: 1, button: 0, clientX: 100, clientY: 5 });
		fireEvent.pointerUp(track, { pointerId: 1 });

		expect(onValueChange).toHaveBeenCalled();
	});
});
