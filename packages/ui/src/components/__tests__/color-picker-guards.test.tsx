// @vitest-environment jsdom
// The colour picker's guards. The hidden form field ignores edits. A page without `navigator`, or an empty picker,
// copies nothing; a copy confirms for a moment. `useColorPicker` cannot open a disabled picker, and only reports a
// controlled open. A drag that the picker turns read-only under emits nothing more. The required field hands its focus
// to a registered input. The area and slider mark a drag; a disabled wheel leaves the tab order. The eyedropper renders
// nothing on the server, does nothing once the browser takes EyeDropper away, and its sampler returns the colour, null
// for a cancel, and rethrows anything else. Channel fields revert on Escape, keep an unchanged value, commit a typed one,
// and give way to a consumer key handler; a controlled format only reports a pick; a picker without opacity has no
// opacity field, and a single format no menu. The typed field keeps a retyped value and marks an invalid picker. The
// copy shortcut copies from a field with nothing selected and leaves a selection to the browser. Pointer ratios and
// track stops follow their sizes and spaces.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { UI_KIT_LABELS_EN } from "@workspace/ui/lib/labels/en";
import { stubResizeObserverForCalendarDropdowns } from "@workspace/ui/testing/calendar-dropdowns";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import * as React from "react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
	ColorPicker,
	ColorPickerArea,
	ColorPickerChannelInput,
	ColorPickerCopy,
	ColorPickerEyeDropper,
	ColorPickerFields,
	ColorPickerInput,
	ColorPickerSlider,
	ColorPickerWheel,
	useColorPicker,
	type ColorPickerColor,
} from "../color-picker";
import { trackStops, useColorPickerContext } from "../color-picker-context";
import { sampleScreenColor, type EyeDropperConstructor } from "../color-picker-controls";

const LABELS = UI_KIT_LABELS_EN.colorPicker;
const COPIED_CONFIRMATION_MS = 1500;
const RED: ColorPickerColor = { space: "rgb", channels: [255, 0, 0], alpha: 1 };
const TRACK_PX = 200;
const THUMB_PX = 20;
const HALFWAY_PX = 100;
const CURVED_STOPS = 13;
const HSL_LIGHTNESS_STOPS = 3;
const LINEAR_STOPS = 2;

type OnValueChange = (value: string | null) => void;

beforeEach((): void => {
	stubResizeObserverForCalendarDropdowns();
	HTMLElement.prototype.setPointerCapture = vi.fn();
	HTMLElement.prototype.releasePointerCapture = vi.fn();
});

afterEach((): void => {
	cleanup();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
	vi.useRealTimers();
	Reflect.deleteProperty(navigator, "clipboard");
});

function stubClipboard(writeText: (text: string) => Promise<void>): void {
	Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
}

function renderPicker(ui: React.ReactElement): ReturnType<typeof render> {
	return render(ui, { wrapper: UiKitTestProviders });
}

function ApiButtons(): React.JSX.Element {
	const picker = useColorPicker();
	const open = React.useCallback((): void => {
		picker.setOpen(true);
	}, [picker]);
	return (
		<>
			<button type="button" onClick={open}>
				Open it
			</button>
			<output>{picker.open ? "open" : "closed"}</output>
		</>
	);
}

describe("ColorPicker root guards", () => {
	it("ignores edits to the hidden form field", (): void => {
		const onValueChange = vi.fn<OnValueChange>();
		const { container } = renderPicker(<ColorPicker aria-label="Colour" name="brand" defaultValue="#ff0000" onValueChange={onValueChange} />);
		const field = container.querySelector<HTMLInputElement>('input[name="brand"]');
		if (field === null) {
			throw new Error("no hidden field");
		}
		fireEvent.change(field, { target: { value: "#00ff00" } });

		expect(onValueChange).not.toHaveBeenCalled();
	});

	it("copies nothing without navigator or from an empty picker, and confirms a copy for a moment", async (): Promise<void> => {
		const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined);
		stubClipboard(writeText);
		renderPicker(
			<ColorPicker aria-label="Colour">
				<ColorPickerCopy />
			</ColorPicker>,
		);
		fireEvent.click(screen.getByRole("button", { name: LABELS.copy }));
		expect(writeText).not.toHaveBeenCalled();
		cleanup();

		vi.useFakeTimers();
		renderPicker(
			<ColorPicker aria-label="Colour" defaultValue="#ff0000">
				<ColorPickerCopy />
			</ColorPicker>,
		);
		await act(async (): Promise<void> => {
			fireEvent.click(screen.getByRole("button", { name: LABELS.copy }));
			await Promise.resolve();
		});
		expect(screen.getByRole("button", { name: LABELS.copied })).toBeTruthy();
		act((): void => {
			vi.advanceTimersByTime(COPIED_CONFIRMATION_MS);
		});
		expect(screen.getByRole("button", { name: LABELS.copy })).toBeTruthy();
		vi.useRealTimers();
		cleanup();

		vi.stubGlobal("navigator", undefined);
		renderPicker(
			<ColorPicker aria-label="Colour" defaultValue="#ff0000">
				<ColorPickerCopy />
			</ColorPicker>,
		);
		fireEvent.click(screen.getByRole("button", { name: LABELS.copy }));
		expect(writeText).toHaveBeenCalledTimes(1);
	});

	it("copies nothing when a part asks an empty picker to copy", (): void => {
		const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined);
		stubClipboard(writeText);
		function CopyThroughContext(): React.JSX.Element {
			const { copy } = useColorPickerContext("CopyThroughContext");
			const handleClick = React.useCallback((): void => {
				copy();
			}, [copy]);
			return (
				<button type="button" onClick={handleClick}>
					Copy it
				</button>
			);
		}
		renderPicker(
			<ColorPicker aria-label="Colour">
				<CopyThroughContext />
			</ColorPicker>,
		);
		fireEvent.click(screen.getByRole("button", { name: "Copy it" }));

		expect(writeText).not.toHaveBeenCalled();
	});

	it("cannot open a disabled picker, and only reports a controlled open", (): void => {
		renderPicker(
			<ColorPicker aria-label="Colour" disabled>
				<ApiButtons />
			</ColorPicker>,
		);
		fireEvent.click(screen.getByRole("button", { name: "Open it" }));
		expect(screen.getByText("closed")).toBeTruthy();
		cleanup();

		const onOpenChange = vi.fn<(open: boolean) => void>();
		renderPicker(
			<ColorPicker aria-label="Colour" open={false} onOpenChange={onOpenChange}>
				<ApiButtons />
			</ColorPicker>,
		);
		fireEvent.click(screen.getByRole("button", { name: "Open it" }));
		expect(onOpenChange).toHaveBeenCalledWith(true);
		expect(screen.getByText("closed")).toBeTruthy();
	});

	it("emits nothing more from a drag the picker turns read-only under", (): void => {
		const onValueChange = vi.fn<OnValueChange>();
		const { rerender } = renderPicker(
			<ColorPicker aria-label="Colour" defaultValue="#ff0000" onValueChange={onValueChange}>
				<ColorPickerArea />
			</ColorPicker>,
		);
		const area = screen.getByRole("slider", { name: LABELS.area });
		fireEvent.pointerDown(area, { pointerId: 1, button: 0, clientX: 10, clientY: 10 });
		expect(area.hasAttribute("data-dragging")).toBe(true);
		const emitted = onValueChange.mock.calls.length;
		rerender(
			<ColorPicker aria-label="Colour" defaultValue="#ff0000" onValueChange={onValueChange} readOnly>
				<ColorPickerArea />
			</ColorPicker>,
		);
		fireEvent.pointerMove(area, { pointerId: 1, clientX: 30, clientY: 30 });

		expect(onValueChange).toHaveBeenCalledTimes(emitted);
	});

	it("hands a required field's focus to a registered input", (): void => {
		const { container } = renderPicker(
			<ColorPicker aria-label="Colour" name="brand" required>
				<ColorPickerInput />
			</ColorPicker>,
		);
		const field = container.querySelector<HTMLInputElement>('input[name="brand"]');
		act((): void => {
			field?.focus();
		});

		expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "Colour" }));
	});
});

describe("ColorPicker control guards", () => {
	it("marks a slider drag, and takes a disabled wheel out of the tab order", (): void => {
		renderPicker(
			<ColorPicker aria-label="Colour" defaultValue="#ff0000">
				<ColorPickerSlider channel="hue" />
			</ColorPicker>,
		);
		const slider = screen.getByRole("slider", { name: LABELS.hue });
		fireEvent.pointerDown(slider, { pointerId: 1, button: 0, clientX: 10, clientY: 10 });
		expect(slider.hasAttribute("data-dragging")).toBe(true);
		cleanup();

		renderPicker(
			<ColorPicker aria-label="Colour" defaultValue="#ff0000" disabled>
				<ColorPickerWheel />
			</ColorPicker>,
		);
		const wheel = screen.getByRole("slider", { name: LABELS.hue });
		expect(wheel.getAttribute("tabindex")).toBe("-1");
		expect(wheel.getAttribute("aria-disabled")).toBe("true");
	});

	it("renders no eyedropper on the server, and does nothing once the browser takes EyeDropper away", (): void => {
		const open = vi.fn<() => Promise<{ sRGBHex: string }>>().mockResolvedValue({ sRGBHex: "#00ff00" });
		class FakeEyeDropper {
			public open(): Promise<{ sRGBHex: string }> {
				return open();
			}
		}
		vi.stubGlobal("EyeDropper", FakeEyeDropper);
		expect(
			renderToString(
				<UiKitTestProviders>
					<ColorPicker aria-label="Colour">
						<ColorPickerEyeDropper />
					</ColorPicker>
				</UiKitTestProviders>,
			),
		).not.toContain("color-picker-eye-dropper");

		renderPicker(
			<ColorPicker aria-label="Colour" defaultValue="#ff0000">
				<ColorPickerEyeDropper />
			</ColorPicker>,
		);
		const button = screen.getByRole("button", { name: LABELS.eyeDropper });
		vi.stubGlobal("EyeDropper", undefined);
		fireEvent.click(button);
		expect(open).not.toHaveBeenCalled();
	});

	it("samples a colour, reads a cancel as nothing, and rethrows any other failure", async (): Promise<void> => {
		function dropper(open: () => Promise<{ sRGBHex: string }>): EyeDropperConstructor {
			return class {
				public open(): Promise<{ sRGBHex: string }> {
					return open();
				}
			};
		}

		await expect(sampleScreenColor(dropper(vi.fn<() => Promise<{ sRGBHex: string }>>().mockResolvedValue({ sRGBHex: "#ff0000" })))).resolves.toMatchObject({
			channels: [255, 0, 0],
		});
		await expect(sampleScreenColor(dropper(vi.fn<() => Promise<{ sRGBHex: string }>>().mockRejectedValue(new DOMException("Cancelled", "AbortError"))))).resolves.toBeNull();
		await expect(sampleScreenColor(dropper(vi.fn<() => Promise<{ sRGBHex: string }>>().mockRejectedValue(new Error("Sampler crashed"))))).rejects.toThrow("Sampler crashed");
	});
});

describe("ColorPicker field guards", () => {
	function preventKeys(event: React.KeyboardEvent<HTMLInputElement>): void {
		event.preventDefault();
	}

	it("reverts a channel on Escape, keeps an unchanged one, commits a typed one, and gives way to a consumer key handler", (): void => {
		const onValueChange = vi.fn<OnValueChange>();
		renderPicker(
			<ColorPicker aria-label="Colour" defaultValue="#ff0000" format="rgb" onValueChange={onValueChange}>
				<ColorPickerChannelInput channel="red" />
				<ColorPickerChannelInput channel="green" onKeyDown={preventKeys} />
			</ColorPicker>,
		);
		const red = screen.getByRole("spinbutton", { name: LABELS.red });
		fireEvent.change(red, { target: { value: "12" } });
		fireEvent.keyDown(red, { key: "Escape" });
		expect(red).toHaveProperty("value", "255");

		fireEvent.change(red, { target: { value: "12" } });
		fireEvent.change(red, { target: { value: "255" } });
		fireEvent.blur(red);
		expect(onValueChange).not.toHaveBeenCalled();

		fireEvent.change(red, { target: { value: "12" } });
		fireEvent.blur(red);
		expect(onValueChange).toHaveBeenLastCalledWith("rgb(12 0 0)");

		const green = screen.getByRole("spinbutton", { name: LABELS.green });
		expect(fireEvent.keyDown(green, { key: "ArrowUp" })).toBe(false);
		expect(onValueChange).toHaveBeenCalledTimes(1);
	});

	it("only reports a pick of a controlled format, drops opacity without alpha, and drops the menu for one format", async (): Promise<void> => {
		const onFormatChange = vi.fn<(format: string) => void>();
		renderPicker(
			<ColorPicker aria-label="Colour" defaultValue="#ff0000">
				<ColorPickerFields format="hex" onFormatChange={onFormatChange} />
			</ColorPicker>,
		);
		fireEvent.click(screen.getByRole("button", { name: LABELS.formatTrigger(LABELS.formatNames.hex) }));
		fireEvent.click(await screen.findByRole("menuitemradio", { name: new RegExp(LABELS.formatNames.rgb, "u") }));
		expect(onFormatChange).toHaveBeenCalledWith("rgb");
		expect(screen.getByRole("button", { name: LABELS.formatTrigger(LABELS.formatNames.hex) })).toBeTruthy();
		cleanup();

		const { container } = renderPicker(
			<ColorPicker aria-label="Colour" defaultValue="#ff0000" alpha={false}>
				<ColorPickerFields formats={["rgb"]} />
			</ColorPicker>,
		);
		expect(screen.queryByRole("spinbutton", { name: LABELS.alpha })).toBeNull();
		expect(screen.queryByRole("button", { name: /format/iu })).toBeNull();
		const fields = container.querySelector("[data-slot=color-picker-fields] > div");
		expect(fields?.firstElementChild?.getAttribute("data-slot")).not.toBe("separator");
	});

	it("keeps a retyped value in the typed field, and marks an invalid picker", (): void => {
		const onValueChange = vi.fn<OnValueChange>();
		renderPicker(
			<ColorPicker aria-label="Colour" defaultValue="#ff0000" invalid onValueChange={onValueChange}>
				<ColorPickerInput />
			</ColorPicker>,
		);
		const input = screen.getByRole("textbox", { name: "Colour" });
		expect(input.getAttribute("aria-invalid")).toBe("true");
		const shown = input.getAttribute("value") ?? "";
		fireEvent.change(input, { target: { value: "#00ff00" } });
		fireEvent.change(input, { target: { value: shown } });
		fireEvent.blur(input);

		expect(onValueChange).not.toHaveBeenCalled();
	});

	it("copies from a field with nothing selected, and leaves a field's selection to the browser", async (): Promise<void> => {
		const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined);
		stubClipboard(writeText);
		renderPicker(
			<ColorPicker aria-label="Colour" defaultValue="#ff0000" format="rgb">
				<ColorPickerChannelInput channel="red" />
			</ColorPicker>,
		);
		const red = screen.getByRole<HTMLInputElement>("spinbutton", { name: LABELS.red });
		red.focus();
		red.setSelectionRange(0, 2);
		expect(fireEvent.keyDown(red, { key: "c", ctrlKey: true })).toBe(true);

		red.setSelectionRange(1, 1);
		await act(async (): Promise<void> => {
			fireEvent.keyDown(red, { key: "c", ctrlKey: true });
			await Promise.resolve();
		});
		expect(writeText).toHaveBeenCalledTimes(1);
	});
});

describe("colour picker geometry", () => {
	it("reads a pointer's place along a laid-out track, short of the thumb at each end", (): void => {
		vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, TRACK_PX, THUMB_PX));
		const onValueChange = vi.fn<OnValueChange>();
		renderPicker(
			<ColorPicker aria-label="Colour" defaultValue="#ff0000" format="hsl" onValueChange={onValueChange}>
				<ColorPickerSlider channel="hue" />
			</ColorPicker>,
		);
		fireEvent.pointerDown(screen.getByRole("slider", { name: LABELS.hue }), { pointerId: 1, button: 0, clientX: HALFWAY_PX, clientY: 0 });

		// Halfway along the hue track is cyan's hue, 180°.
		expect(onValueChange.mock.lastCall?.at(0)).toMatch(/^hsl\(180/u);
	});

	it("samples a hue track around oklch, and a lightness track through its midpoint in hsl", (): void => {
		expect(trackStops(RED, "oklch", "hue")).toHaveLength(CURVED_STOPS);
		expect(trackStops(RED, "hsl", "lightness")).toHaveLength(HSL_LIGHTNESS_STOPS);
		expect(trackStops(RED, "hsl", "saturation")).toHaveLength(LINEAR_STOPS);
		expect(trackStops(RED, "rgb", "red")).toHaveLength(LINEAR_STOPS);
	});
});
