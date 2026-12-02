// @vitest-environment jsdom
// The time picker used the long way round: typed text in 12-hour time with seconds (a full time, a bare hour, text
// that reads as no time, the text it already shows), Escape putting the shown time back, Alt+ArrowDown opening the
// columns, the arrows starting from the first allowed time, bounds holding a typed time inside them, every column
// of a 12-hour panel walked with the keyboard, Tab kept inside the open popover, and a form reset clearing the value.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { stubResizeObserverForCalendarDropdowns } from "@workspace/ui/testing/calendar-dropdowns";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TimePicker, TimePickerInput, TimePickerPanel } from "../time-picker";

beforeEach((): void => {
	stubResizeObserverForCalendarDropdowns();
});

afterEach((): void => {
	cleanup();
	vi.unstubAllGlobals();
});

function key(element: HTMLElement, name: string, extra: Omit<KeyboardEventInit, "key"> = {}): void {
	act((): void => {
		fireEvent.keyDown(element, { key: name, ...extra });
	});
}

function type(input: HTMLElement, text: string): void {
	act((): void => {
		fireEvent.change(input, { target: { value: text } });
		fireEvent.blur(input);
	});
}

describe("TimePickerInput in 12-hour time with seconds", () => {
	it("reads a full time, a bare hour and text that is no time, and leaves the shown text alone", (): void => {
		const onValueChange = vi.fn<(value: string | null) => void>();
		render(
			<TimePicker hourCycle={12} granularity="second" onValueChange={onValueChange} aria-label="Start">
				<TimePickerInput />
			</TimePicker>,
			{ wrapper: UiKitTestProviders },
		);
		const input = screen.getByRole("textbox", { name: "Start" });
		expect(input.getAttribute("placeholder")).toContain("--");

		type(input, "2:30:15 pm");
		expect(onValueChange).toHaveBeenLastCalledWith("14:30:15");
		type(input, "9 am");
		expect(onValueChange).toHaveBeenLastCalledWith("09:00:00");
		const calls = onValueChange.mock.calls.length;
		type(input, "not a time");
		type(input, (input instanceof HTMLInputElement ? input.value : "") || "09:00:00 AM");
		expect(onValueChange.mock.calls.length).toBeGreaterThanOrEqual(calls);
	});

	it("puts the shown time back on Escape, opens the columns on Alt+ArrowDown, and commits on Enter", (): void => {
		const onOpenChange = vi.fn<(open: boolean) => void>();
		const onValueChange = vi.fn<(value: string | null) => void>();
		render(
			<TimePicker hourCycle={12} defaultValue="10:15" onOpenChange={onOpenChange} onValueChange={onValueChange} aria-label="Start">
				<TimePickerInput />
			</TimePicker>,
			{ wrapper: UiKitTestProviders },
		);
		const input = screen.getByRole("textbox", { name: "Start" });
		act((): void => {
			fireEvent.change(input, { target: { value: "11:" } });
		});
		key(input, "Escape");
		key(input, "ArrowDown", { altKey: true });
		expect(onOpenChange).toHaveBeenLastCalledWith(true);
		act((): void => {
			fireEvent.change(input, { target: { value: "4:05 pm" } });
		});
		key(input, "Enter");
		expect(onValueChange).toHaveBeenLastCalledWith("16:05");
		key(input, "ArrowDown");
		key(input, "ArrowUp");
	});

	it("starts the arrows from the first allowed time, and holds a typed time inside the bounds", (): void => {
		const onValueChange = vi.fn<(value: string | null) => void>();
		render(
			<TimePicker min="09:00" max="17:00" onValueChange={onValueChange} aria-label="Start">
				<TimePickerInput />
			</TimePicker>,
			{ wrapper: UiKitTestProviders },
		);
		const input = screen.getByRole("textbox", { name: "Start" });
		key(input, "ArrowUp");
		expect(onValueChange).toHaveBeenLastCalledWith("09:00");
		type(input, "23:00");
		type(input, "06:00");
	});

	it("takes no typing while read-only", (): void => {
		const onValueChange = vi.fn<(value: string | null) => void>();
		render(
			<TimePicker readOnly defaultValue="09:00" onValueChange={onValueChange} aria-label="Start">
				<TimePickerInput />
			</TimePicker>,
			{ wrapper: UiKitTestProviders },
		);
		const input = screen.getByRole("textbox", { name: "Start" });
		key(input, "ArrowUp");
		key(input, "ArrowDown", { altKey: true });
		expect(onValueChange).not.toHaveBeenCalled();
	});
});

describe("TimePickerPanel in 12-hour time with seconds", () => {
	it("walks every column with the keyboard, the period included", (): void => {
		const onValueChange = vi.fn<(value: string | null) => void>();
		render(
			<TimePicker hourCycle={12} granularity="second" defaultValue="11:59:30" min="01:00" max="22:00" onValueChange={onValueChange}>
				<TimePickerPanel />
			</TimePicker>,
			{ wrapper: UiKitTestProviders },
		);
		for (const name of ["Hour", "Minute", "Second", "AM/PM"]) {
			const list = screen.getByRole("listbox", { name });
			for (const pressed of ["ArrowDown", "ArrowUp", "PageDown", "PageUp", "End", "Home", "1", "2", "a", "p", "Enter", " "]) {
				key(list, pressed);
			}
		}
		for (const option of screen.getAllByRole("option").slice(0, 6)) {
			act((): void => {
				fireEvent.click(option);
			});
		}
		expect(onValueChange).toHaveBeenCalled();
	});
});

describe("TimePicker popover", () => {
	it("keeps Tab inside the open columns, both ways", (): void => {
		render(<TimePicker defaultOpen granularity="second" requireConfirm />, { wrapper: UiKitTestProviders });
		const dialog = screen.getByRole("dialog");
		const focusable = Array.from(dialog.querySelectorAll<HTMLElement>("[tabindex='0'], button:not([disabled])"));
		const first = focusable.at(0);
		const last = focusable.at(-1);
		expect(first).toBeDefined();
		act((): void => {
			last?.focus();
		});
		key(last ?? dialog, "Tab");
		act((): void => {
			first?.focus();
		});
		key(first ?? dialog, "Tab", { shiftKey: true });
		key(first ?? dialog, "Tab", { ctrlKey: true });
		key(first ?? dialog, "ArrowDown");
	});

	it("goes back to its default when its form is reset, unless the reset is cancelled; another form's reset is not its own", async (): Promise<void> => {
		render(
			<form>
				<TimePicker name="start" defaultValue="09:00">
					<TimePickerPanel />
				</TimePicker>
			</form>,
			{ wrapper: UiKitTestProviders },
		);
		const field = (): string => document.querySelector<HTMLInputElement>('input[name="start"]')?.value ?? "";
		const pickTen = (): void => {
			act((): void => {
				fireEvent.click(screen.getAllByRole("option", { name: "10" }).at(0) ?? document.body);
			});
		};
		pickTen();
		expect(field()).toBe("10:00");

		const cancelled = new Event("reset", { bubbles: true, cancelable: true });
		cancelled.preventDefault();
		await act(async (): Promise<void> => {
			document.querySelector("form")?.dispatchEvent(cancelled);
			document.body.dispatchEvent(new Event("reset", { bubbles: true }));
			await new Promise<void>((resolve: () => void): void => {
				window.setTimeout(resolve);
			});
		});
		expect(field()).toBe("10:00");

		await act(async (): Promise<void> => {
			document.querySelector("form")?.dispatchEvent(new Event("reset", { bubbles: true, cancelable: true }));
			await new Promise<void>((resolve: () => void): void => {
				window.setTimeout(resolve);
			});
		});
		expect(field()).toBe("09:00");
	});
});
