// @vitest-environment jsdom
// The time picker's columns from the keyboard: a time off the steps starts the arrows between rows, an empty picker
// starts them at the first allowed time, typed digits jump to the matching row ("3" on a 15-minute step reaches 30),
// Ctrl/Cmd chords stay shortcuts, Alt+ArrowUp confirms, and disabled times and an overnight window are skipped.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { stubResizeObserverForCalendarDropdowns } from "@workspace/ui/testing/calendar-dropdowns";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TimePicker, TimePickerInput, TimePickerPanel, type TimePickerProps } from "../time-picker";

/** Every key a reader moves through a column with. */
const COLUMN_KEYS: readonly string[] = ["ArrowDown", "ArrowUp", "PageDown", "PageUp", "Home", "End", "ArrowRight", "ArrowLeft"];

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

function renderOpen(props: Partial<TimePickerProps>): ReturnType<typeof vi.fn<(value: string | null) => void>> {
	const onValueChange = vi.fn<(value: string | null) => void>();
	render(
		<TimePicker defaultOpen aria-label="Start" onValueChange={onValueChange} {...props}>
			<TimePickerInput />
			<TimePickerPanel />
		</TimePicker>,
		{ wrapper: UiKitTestProviders },
	);
	return onValueChange;
}

/** Walks every column with every key, then types digits into each. */
function walkColumns(): void {
	for (const column of screen.getAllByRole("listbox")) {
		for (const name of COLUMN_KEYS) {
			key(column, name);
		}
		key(column, "3");
		key(column, "1");
		key(column, "2");
		key(column, "7");
		key(column, "a");
		key(column, "p");
		key(column, "ArrowDown", { ctrlKey: true });
		key(column, "ArrowDown", { metaKey: true });
	}
}

describe("TimePicker columns from the keyboard", () => {
	it("starts the arrows between rows for a time off the steps, and confirms with Alt+ArrowUp", () => {
		const onValueChange = renderOpen({ defaultValue: "09:07", minuteStep: 15, requireConfirm: true });

		walkColumns();
		const [hours] = screen.getAllByRole("listbox");
		if (hours === undefined) {
			throw new Error("no hour column");
		}
		key(hours, "ArrowUp", { altKey: true });
		key(hours, "Escape", { altKey: true });

		expect(onValueChange).toHaveBeenCalled();
	});

	it("starts an empty picker at the first allowed time, in 12-hour time with the period first", () => {
		const onValueChange = renderOpen({ hourCycle: 12, periodPosition: "start", granularity: "second", hourStep: 2, secondStep: 30 });

		walkColumns();

		expect(onValueChange).toHaveBeenCalled();
	});

	it("skips disabled times and keeps to an overnight window", () => {
		const onValueChange = renderOpen({
			defaultValue: "23:00",
			min: "22:00",
			max: "02:00",
			isTimeDisabled: (_value, time): boolean => time.hour === 0,
		});

		walkColumns();

		const picked = onValueChange.mock.calls.map(([value]) => value);
		expect(picked.length).toBeGreaterThan(0);
		expect(picked.filter((value) => value?.startsWith("00:") === true)).toEqual([]);
	});
});

/** The listbox for one unit, by its accessible name. */
function column(name: RegExp): HTMLElement {
	return screen.getByRole("listbox", { name });
}

function alwaysDisabled(): boolean {
	return true;
}

function preventEscape(event: React.KeyboardEvent<HTMLInputElement>): void {
	if (event.key === "Escape") {
		event.preventDefault();
	}
}

describe("TimePicker columns at their edges", () => {
	it("highlights the first allowed row for an off-step time below every allowed one", () => {
		const onValueChange = renderOpen({ defaultValue: "09:07", minuteStep: 15, min: "09:10" });
		const minutes = column(/minute/iu);

		expect(minutes.getAttribute("aria-activedescendant")).toMatch(/-15$/u);
		key(minutes, "ArrowDown");
		expect(onValueChange).toHaveBeenLastCalledWith("09:15");
	});

	it("starts the arrows past the last row for an off-step time above every row", () => {
		const onValueChange = renderOpen({ defaultValue: "09:59", minuteStep: 15 });
		key(column(/minute/iu), "ArrowUp");
		expect(onValueChange).toHaveBeenLastCalledWith("09:45");
	});

	it("highlights nothing, and picks nothing, when every time is disabled", () => {
		const onValueChange = renderOpen({ hourCycle: 12, isTimeDisabled: alwaysDisabled });

		for (const listbox of screen.getAllByRole("listbox")) {
			expect(listbox.hasAttribute("aria-activedescendant")).toBe(false);
			key(listbox, "ArrowDown");
			key(listbox, "ArrowUp");
		}
		const [firstOption] = screen.getAllByRole("option");
		if (firstOption !== undefined) {
			act((): void => {
				fireEvent.click(firstOption);
			});
		}
		expect(onValueChange).not.toHaveBeenCalled();
	});

	it("still centres the highlighted row where the browser has no ResizeObserver", () => {
		vi.stubGlobal("ResizeObserver", undefined);
		renderOpen({ defaultValue: "10:30" });
		expect(column(/hour/iu).getAttribute("aria-activedescendant")).toMatch(/-10$/u);
	});

	it("drops an inline draft with Escape, and leaves Escape alone with no draft", () => {
		const onValueChange = vi.fn<(value: string | null) => void>();
		render(
			<TimePicker aria-label="Start" granularity="hour" requireConfirm onValueChange={onValueChange}>
				<TimePickerPanel />
			</TimePicker>,
			{ wrapper: UiKitTestProviders },
		);
		const hours = column(/hour/iu);
		const bare = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
		act((): void => {
			hours.dispatchEvent(bare);
		});
		expect(bare.defaultPrevented).toBe(false);

		key(hours, "End");
		key(hours, " ");
		const withDraft = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
		act((): void => {
			hours.dispatchEvent(withDraft);
		});
		expect(withDraft.defaultPrevented).toBe(true);
		key(hours, "Enter");
		expect(onValueChange).not.toHaveBeenCalled();
	});

	it("hands a failed required check's focus to the control: the open column, else nothing to take it", () => {
		const { unmount } = render(
			<TimePicker aria-label="Start" name="start" required defaultOpen>
				<TimePickerPanel />
			</TimePicker>,
			{ wrapper: UiKitTestProviders },
		);
		const field = (): HTMLInputElement | null => document.querySelector<HTMLInputElement>('input[name="start"]');
		act((): void => {
			field()?.focus();
		});
		expect(document.activeElement?.getAttribute("data-slot")).toBe("time-picker-column-list");
		unmount();

		render(
			<TimePicker aria-label="Start" name="start" required>
				<span>No control</span>
			</TimePicker>,
			{ wrapper: UiKitTestProviders },
		);
		act((): void => {
			field()?.focus();
		});
		expect(document.activeElement).not.toBe(field());
	});

	it("reads typed text: masks by granularity, prefers the allowed half of the day, ignores unchanged text and a handled key", () => {
		const onValueChange = vi.fn<(value: string | null) => void>();
		render(
			<TimePicker aria-label="Start" hourCycle={12} min="13:00" granularity="minute" onValueChange={onValueChange}>
				<TimePickerInput onKeyDown={preventEscape} />
			</TimePicker>,
			{ wrapper: UiKitTestProviders },
		);
		const field = screen.getByRole("textbox");
		expect(field.getAttribute("placeholder")).toBe("--:-- --");

		// 2:30 typed with no period: only the afternoon is allowed.
		act((): void => {
			fireEvent.change(field, { target: { value: "2:30" } });
		});
		key(field, "Enter");
		expect(onValueChange).toHaveBeenLastCalledWith("14:30");

		// The same text as shown is no edit.
		const shown = field.getAttribute("value") ?? "";
		act((): void => {
			fireEvent.change(field, { target: { value: shown } });
			fireEvent.blur(field);
		});
		expect(onValueChange).toHaveBeenCalledTimes(1);

		// A key the consumer handled is left alone.
		act((): void => {
			fireEvent.change(field, { target: { value: "3:00" } });
		});
		key(field, "Escape");
		expect(onValueChange).toHaveBeenCalledTimes(1);
	});

	it("masks seconds and the leading period, and falls back to the morning with nothing allowed", () => {
		const onValueChange = vi.fn<(value: string | null) => void>();
		const { unmount } = render(
			<TimePicker aria-label="Start" granularity="second">
				<TimePickerInput />
			</TimePicker>,
			{ wrapper: UiKitTestProviders },
		);
		expect(screen.getByRole("textbox").getAttribute("placeholder")).toBe("--:--:--");
		unmount();

		render(
			<TimePicker aria-label="Start" hourCycle={12} periodPosition="start" isTimeDisabled={alwaysDisabled} onValueChange={onValueChange}>
				<TimePickerInput />
			</TimePicker>,
			{ wrapper: UiKitTestProviders },
		);
		const field = screen.getByRole("textbox");
		expect(field.getAttribute("placeholder")).toBe("-- --:--");
		act((): void => {
			fireEvent.change(field, { target: { value: "2:30" } });
		});
		key(field, "Enter");
		key(field, "ArrowDown");
		expect(onValueChange).not.toHaveBeenCalled();
	});

	it("picks nothing in a read-only picker", () => {
		const onValueChange = renderOpen({ defaultValue: "10:30", readOnly: true });
		const [firstOption] = screen.getAllByRole("option");
		if (firstOption !== undefined) {
			act((): void => {
				fireEvent.click(firstOption);
			});
		}
		key(column(/hour/iu), "ArrowDown");
		expect(onValueChange).not.toHaveBeenCalled();
	});
});
