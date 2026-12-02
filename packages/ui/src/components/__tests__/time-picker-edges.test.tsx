// @vitest-environment jsdom
// The time picker's quieter paths. An empty controlled value shows nothing, and an invalid picker says so. A trigger
// takes its own children; a panel inside the popup is not its own group; a column list without the fade drops the
// marker; a period column on a 24-hour clock is not drawn. Space on the row already chosen, or a click between rows,
// changes nothing (Space on another row picks it), and the hidden form field ignores edits. Typed text equal to the shown value is no edit; a 12-hour typed time takes the other half of the day
// when only that one is allowed, and keeps its own when neither is; an hour-only picker drops the typed minutes; and an
// arrow after typing steps from what was typed.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { stubResizeObserverForCalendarDropdowns } from "@workspace/ui/testing/calendar-dropdowns";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TimePicker, TimePickerColumn, TimePickerColumns, TimePickerContent, TimePickerInput, TimePickerPanel, TimePickerTrigger, type TimePickerProps } from "../time-picker";

type OnValueChange = (value: string | null) => void;

beforeEach((): void => {
	stubResizeObserverForCalendarDropdowns();
});

afterEach((): void => {
	cleanup();
	vi.unstubAllGlobals();
});

function key(element: HTMLElement, name: string): void {
	act((): void => {
		fireEvent.keyDown(element, { key: name });
	});
}

function type(text: string): HTMLElement {
	const field = screen.getByRole("textbox");
	act((): void => {
		fireEvent.change(field, { target: { value: text } });
	});
	return field;
}

function renderInput(props: Partial<TimePickerProps>): ReturnType<typeof vi.fn<OnValueChange>> {
	const onValueChange = vi.fn<OnValueChange>();
	render(
		<TimePicker aria-label="Start" onValueChange={onValueChange} {...props}>
			<TimePickerInput />
		</TimePicker>,
		{ wrapper: UiKitTestProviders },
	);
	return onValueChange;
}

describe("TimePicker parts", () => {
	it("shows nothing for an empty controlled value and marks an invalid picker", (): void => {
		renderInput({ value: "", invalid: true });
		const field = screen.getByRole("textbox");
		expect(field.getAttribute("value")).toBe("");
		expect(field.getAttribute("aria-invalid")).toBe("true");
	});

	it("draws a trigger's own children, and a panel in the popup is no group of its own", (): void => {
		render(
			<TimePicker aria-label="Start" defaultOpen fade={false} hourCycle={24}>
				<TimePickerTrigger>Pick a time</TimePickerTrigger>
				<TimePickerContent>
					<TimePickerPanel>
						<TimePickerColumns>
							<TimePickerColumn type="hour" />
							<TimePickerColumn type="period" />
						</TimePickerColumns>
					</TimePickerPanel>
				</TimePickerContent>
			</TimePicker>,
			{ wrapper: UiKitTestProviders },
		);
		expect(screen.getByRole("button", { name: "Start" }).textContent).toBe("Pick a time");
		expect(document.querySelector("[data-slot=time-picker-panel]")?.getAttribute("role")).toBeNull();
		const lists = screen.getAllByRole("listbox");
		expect(lists).toHaveLength(1);
		expect(lists.at(0)?.hasAttribute("data-fade")).toBe(false);
	});
});

describe("TimePicker columns that change nothing", () => {
	it("ignores Space on the chosen row, a click between rows, and a scroll", (): void => {
		const onValueChange = vi.fn<OnValueChange>();
		render(
			<TimePicker aria-label="Start" defaultOpen defaultValue="10:30" onValueChange={onValueChange}>
				<TimePickerPanel />
			</TimePicker>,
			{ wrapper: UiKitTestProviders },
		);
		const [hours] = screen.getAllByRole("listbox");
		if (hours === undefined) {
			throw new Error("no hour column");
		}
		key(hours, " ");
		act((): void => {
			fireEvent.click(hours);
			fireEvent.scroll(hours);
		});
		expect(onValueChange).not.toHaveBeenCalled();
		expect(hours.hasAttribute("data-overflow-start")).toBe(false);

		key(hours, "ArrowDown");
		key(hours, " ");
		expect(onValueChange).toHaveBeenLastCalledWith("11:30");
	});
});

describe("TimePicker typed text", () => {
	it("treats the shown text retyped as no edit", (): void => {
		const onValueChange = renderInput({ defaultValue: "10:30", hourCycle: 24 });
		// React drops a change to the value the field already holds, so the edit goes away and comes back.
		type("10:3");
		const field = type("10:30");
		expect(field.getAttribute("value")).toBe("10:30");
		act((): void => {
			fireEvent.blur(field);
		});
		expect(onValueChange).not.toHaveBeenCalled();
	});

	it("leaves the hidden form field to the picker", (): void => {
		const { container } = render(<TimePicker aria-label="Start" name="start" defaultValue="10:30" />, { wrapper: UiKitTestProviders });
		const hidden = container.querySelector<HTMLInputElement>("input[name=start]");
		if (hidden === null) {
			throw new Error("no form field");
		}
		act((): void => {
			fireEvent.change(hidden, { target: { value: "11:00" } });
		});
		expect(screen.getByRole("button").textContent).toContain("10:30");
	});

	it("takes the other half of the day when only it is allowed", (): void => {
		const onValueChange = renderInput({ defaultValue: "11:00", hourCycle: 12, min: "11:00", max: "16:00" });
		key(type("3:00"), "Enter");
		expect(onValueChange).toHaveBeenLastCalledWith("15:00");
	});

	it("keeps the typed half of the day when neither is allowed", (): void => {
		const onValueChange = renderInput({ hourCycle: 12, min: "08:00", max: "10:00" });
		key(type("3:00"), "Enter");
		expect(onValueChange).toHaveBeenLastCalledWith("08:00");
	});

	it("drops typed minutes in an hour-only picker, and an arrow steps from typed text", (): void => {
		const onValueChange = renderInput({ granularity: "hour", hourCycle: 24 });
		key(type("3:45"), "Enter");
		expect(onValueChange).toHaveBeenLastCalledWith("03:00");

		key(type("5:00"), "ArrowUp");
		expect(onValueChange).toHaveBeenLastCalledWith("06:00");
	});
});
