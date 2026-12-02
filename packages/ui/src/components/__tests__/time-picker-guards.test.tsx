// @vitest-environment jsdom
// The time picker's guards. A read-only picker ignores a clear from `useTimePicker`, and a disabled one marks its input.
// Shift+Tab inside the popup moves on by itself unless it is on the first stop. An off-step value outside the window
// leaves its minute column with nothing to highlight. A column outside `TimePickerColumns` has no neighbours for the side
// arrows. Space on an empty picker picks the highlighted row.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { stubResizeObserverForCalendarDropdowns } from "@workspace/ui/testing/calendar-dropdowns";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
	TimePicker,
	TimePickerColumn,
	TimePickerColumns,
	TimePickerContent,
	TimePickerFooter,
	TimePickerInput,
	TimePickerNow,
	TimePickerPanel,
	TimePickerTrigger,
	useTimePicker,
} from "../time-picker";

type OnValueChange = (value: string | null) => void;

beforeEach((): void => {
	stubResizeObserverForCalendarDropdowns();
});

afterEach((): void => {
	cleanup();
	vi.unstubAllGlobals();
});

function ClearThroughApi(): React.JSX.Element {
	const picker = useTimePicker();
	return (
		<button type="button" onClick={picker.clear}>
			Clear it
		</button>
	);
}

function listboxes(): HTMLElement[] {
	return screen.getAllByRole("listbox");
}

describe("TimePicker guards", () => {
	it("ignores a clear from useTimePicker while read-only, and marks a disabled picker's input", (): void => {
		const onValueChange = vi.fn<OnValueChange>();
		render(
			<TimePicker aria-label="Start" defaultValue="09:30" readOnly onValueChange={onValueChange}>
				<ClearThroughApi />
			</TimePicker>,
			{ wrapper: UiKitTestProviders },
		);
		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: "Clear it" }));
		});
		expect(onValueChange).not.toHaveBeenCalled();
		cleanup();

		render(
			<TimePicker aria-label="Start" disabled>
				<TimePickerInput />
			</TimePicker>,
			{ wrapper: UiKitTestProviders },
		);
		expect(document.querySelector("[data-slot=time-picker-input]")?.getAttribute("data-disabled")).toBe("");
	});

	it("leaves Shift+Tab alone away from the first stop in the popup", (): void => {
		render(
			<TimePicker aria-label="Start" defaultOpen defaultValue="09:30">
				<TimePickerTrigger />
				<TimePickerContent>
					<TimePickerColumns />
					<TimePickerFooter>
						<TimePickerNow />
					</TimePickerFooter>
				</TimePickerContent>
			</TimePicker>,
			{ wrapper: UiKitTestProviders },
		);
		const now = screen.getByRole("button", { name: /now/iu });
		now.focus();

		// fireEvent returns true when nothing prevented the default: the browser moves focus itself.
		expect(fireEvent.keyDown(now, { key: "Tab", shiftKey: true })).toBe(true);
	});

	it("highlights nothing in the minute column of an off-step value outside the window", (): void => {
		render(
			<TimePicker aria-label="Start" defaultValue="08:07" min="09:00" minuteStep={15}>
				<TimePickerPanel />
			</TimePicker>,
			{ wrapper: UiKitTestProviders },
		);
		const [, minutes] = listboxes();

		expect(minutes?.querySelector("[data-highlighted]")).toBeNull();
		expect(minutes?.hasAttribute("aria-activedescendant")).toBe(false);
	});

	it("gives a column outside TimePickerColumns no neighbours for the side arrows", (): void => {
		render(
			<TimePicker aria-label="Start" defaultValue="09:30">
				<TimePickerPanel>
					<TimePickerColumn type="hour" />
				</TimePickerPanel>
			</TimePicker>,
			{ wrapper: UiKitTestProviders },
		);
		const [hours] = listboxes();
		if (hours === undefined) {
			throw new Error("no hour column");
		}
		hours.focus();
		act((): void => {
			fireEvent.keyDown(hours, { key: "ArrowRight" });
		});

		expect(document.activeElement).toBe(hours);
	});

	it("picks the highlighted row with Space on an empty picker", (): void => {
		const onValueChange = vi.fn<OnValueChange>();
		render(
			<TimePicker aria-label="Start" onValueChange={onValueChange}>
				<TimePickerPanel />
			</TimePicker>,
			{ wrapper: UiKitTestProviders },
		);
		const [hours] = listboxes();
		if (hours === undefined) {
			throw new Error("no hour column");
		}
		act((): void => {
			fireEvent.keyDown(hours, { key: " " });
		});

		expect(onValueChange).toHaveBeenCalledTimes(1);
	});
});
