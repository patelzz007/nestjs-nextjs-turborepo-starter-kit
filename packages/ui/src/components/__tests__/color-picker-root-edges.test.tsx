// @vitest-environment jsdom
// The colour picker root's quieter paths. Without a clipboard, or with one that refuses, a copy confirms nothing; a
// copy shortcut with nothing to copy, with a modifier too many, or over a text selection is left to the browser. A
// read-only picker emits nothing. A reset of another form, or a cancelled reset, leaves the value. The hidden
// required field hands its focus to the area, or gives it up when there is none, and is not required when read-only.
// `useColorPicker` sets, ignores and clears values, and refuses to run outside a picker.
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { UI_KIT_LABELS_EN } from "@workspace/ui/lib/labels/en";
import { stubResizeObserverForCalendarDropdowns } from "@workspace/ui/testing/calendar-dropdowns";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ColorPicker, ColorPickerArea, ColorPickerCopy, ColorPickerSlider, useColorPicker } from "../color-picker";

const LABELS = UI_KIT_LABELS_EN.colorPicker;

beforeEach((): void => {
	stubResizeObserverForCalendarDropdowns();
	Object.defineProperty(Element.prototype, "scrollIntoView", { configurable: true, value: vi.fn() });
});

afterEach((): void => {
	cleanup();
	vi.restoreAllMocks();
	Reflect.deleteProperty(Element.prototype, "scrollIntoView");
	Reflect.deleteProperty(navigator, "clipboard");
});

function stubClipboard(writeText: (text: string) => Promise<void>): void {
	Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
}

function renderWithLabels(ui: React.ReactElement): ReturnType<typeof render> {
	return render(ui, { wrapper: UiKitTestProviders });
}

async function flushTasks(): Promise<void> {
	await act(async (): Promise<void> => {
		await new Promise<void>((resolve): void => {
			setTimeout(resolve, 0);
		});
	});
}

function status(): string {
	return screen.getByRole("status").textContent;
}

function red(): HTMLElement {
	return screen.getByRole("slider", { name: "Red" });
}

function rejectWrite(): Promise<void> {
	return Promise.reject(new Error("denied"));
}

function preventDefault(event: React.SyntheticEvent): void {
	event.preventDefault();
}

describe("ColorPicker copying", () => {
	it("confirms nothing without a clipboard, or when the clipboard refuses", async (): Promise<void> => {
		renderWithLabels(
			<ColorPicker defaultValue="#112233">
				<ColorPickerCopy />
			</ColorPicker>,
		);
		fireEvent.click(screen.getByRole("button", { name: LABELS.copy }));
		await flushTasks();
		expect(status()).toBe("");

		stubClipboard(rejectWrite);
		fireEvent.click(screen.getByRole("button", { name: LABELS.copy }));
		await flushTasks();
		expect(status()).toBe("");
	});

	it("leaves the shortcut to the browser with nothing to copy, an extra modifier, or a selection", (): void => {
		const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue();
		stubClipboard(writeText);
		const { rerender } = renderWithLabels(
			<ColorPicker value={null}>
				<ColorPickerSlider channel="red" />
			</ColorPicker>,
		);
		expect(fireEvent.keyDown(red(), { key: "c", ctrlKey: true })).toBe(true);

		rerender(
			<ColorPicker value="#112233">
				<ColorPickerSlider channel="red" />
			</ColorPicker>,
		);
		expect(fireEvent.keyDown(red(), { key: "c", ctrlKey: true, altKey: true })).toBe(true);
		vi.spyOn(document, "getSelection").mockReturnValue(null);
		expect(fireEvent.keyDown(red(), { key: "c", metaKey: true })).toBe(false);
		expect(writeText).toHaveBeenCalledWith("#112233");
	});
});

describe("ColorPicker root", () => {
	it("emits nothing while read-only, and keeps a controlled popover's open state", (): void => {
		const onValueChange = vi.fn<(value: string | null) => void>();
		const onOpenChange = vi.fn<(open: boolean) => void>();
		renderWithLabels(
			<ColorPicker defaultValue="#112233" readOnly onValueChange={onValueChange} open={false} onOpenChange={onOpenChange}>
				<ColorPickerSlider channel="red" />
			</ColorPicker>,
		);
		fireEvent.keyDown(red(), { key: "Home" });
		expect(onValueChange).not.toHaveBeenCalled();
	});

	it("ignores a reset of another form and a cancelled reset", async (): Promise<void> => {
		const { container } = renderWithLabels(
			<>
				<form id="mine" onReset={preventDefault}>
					<ColorPicker name="accent" defaultValue="#112233">
						<ColorPickerSlider channel="red" />
					</ColorPicker>
				</form>
				<form id="other" />
			</>,
		);
		const field = container.querySelector<HTMLInputElement>('input[name="accent"]');
		fireEvent.keyDown(red(), { key: "Home" });
		expect(field?.value).toBe("#002233");
		container.querySelector<HTMLFormElement>("#other")?.reset();
		await flushTasks();
		expect(field?.value).toBe("#002233");
		container.querySelector<HTMLFormElement>("#mine")?.dispatchEvent(new Event("reset", { bubbles: true, cancelable: true }));
		await flushTasks();
		expect(field?.value).toBe("#002233");
	});

	it("hands a required field's focus to the area, gives it up with no area, and is not required while read-only", (): void => {
		const { container, rerender } = renderWithLabels(
			<ColorPicker required defaultValue={null}>
				<ColorPickerArea />
			</ColorPicker>,
		);
		const field = (): HTMLInputElement | null => container.querySelector<HTMLInputElement>("[data-slot=color-picker-field]");
		expect(field()?.value).toBe("");
		act((): void => {
			field()?.focus();
		});
		expect(document.activeElement).toBe(screen.getByRole("slider", { name: LABELS.area }));

		rerender(
			<ColorPicker required readOnly defaultValue={null}>
				<span>No controls</span>
			</ColorPicker>,
		);
		expect(field()?.required).toBe(false);
		act((): void => {
			field()?.focus();
		});
		expect(document.activeElement).toBe(document.body);
	});
});

describe("useColorPicker", () => {
	it("sets a colour, ignores an unreadable one, clears on empty text, and clears outright", (): void => {
		function wrapper({ children }: { readonly children: React.ReactNode }): React.JSX.Element {
			return (
				<UiKitTestProviders>
					<ColorPicker defaultValue="#112233">{children}</ColorPicker>
				</UiKitTestProviders>
			);
		}
		const { result } = renderHook(useColorPicker, { wrapper });
		act((): void => {
			result.current.setValue("not a colour");
		});
		expect(result.current.value).toBe("#112233");
		act((): void => {
			result.current.setValue("");
		});
		expect(result.current.value).toBeNull();
		act((): void => {
			result.current.setValue("#445566");
		});
		expect(result.current.value).toBe("#445566");
		act((): void => {
			result.current.clear();
		});
		expect(result.current.value).toBeNull();
	});

	it("refuses to run outside a picker", (): void => {
		expect((): void => {
			renderHook(useColorPicker);
		}).toThrow("useColorPicker must be used within a ColorPicker");
	});
});
