// @vitest-environment jsdom
// The date selector at its edges. Its parts' context is refused outside a selector. An empty allowed-period list keeps
// the default period. A range's second day after its start ends it, and a day period keeps only a picked year.
// Weekday headers fall back to the full name when the short one is blank, and the week can start on another day.
// Hovering a day outside a range previews nothing. Clearing while typing empties the field, and the field can be left
// out.
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { stubResizeObserverForCalendarDropdowns } from "@workspace/ui/testing/calendar-dropdowns";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { format } from "date-fns";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DateSelector, useDateSelector, useDateSelectorContext, type DateSelectorValue } from "../date-selector";

const MARCH_10 = new Date(2026, 2, 10);
const MARCH_14 = new Date(2026, 2, 14);
const DAY_OF_MARCH_14: DateSelectorValue = { period: "day", operator: "is", startDate: MARCH_14 };
const MONDAY = 1;
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const BLANK_SHORT_WEEKDAYS = WEEKDAYS.map((): string => "");

function noop(): void {
	return;
}

beforeEach((): void => {
	stubResizeObserverForCalendarDropdowns();
	vi.stubGlobal("matchMedia", (query: string): Pick<MediaQueryList, "matches" | "media" | "addEventListener" | "removeEventListener"> => ({
		matches: false,
		media: query,
		addEventListener: noop,
		removeEventListener: noop,
	}));
});

afterEach((): void => {
	cleanup();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

function dayButton(date: Date): HTMLButtonElement {
	const button = document.querySelector<HTMLButtonElement>(`button[data-day="${format(date, "yyyy-MM-dd")}"]`);
	if (button === null) {
		throw new Error(`No day button for ${date.toDateString()}`);
	}
	return button;
}

describe("DateSelector edges", () => {
	it("refuses its parts' context outside a selector", (): void => {
		vi.spyOn(console, "error").mockImplementation(noop);

		expect((): void => {
			renderHook(() => useDateSelectorContext());
		}).toThrow("useDateSelectorContext must be used inside a DateSelector.");
	});

	it("keeps the default period when the allowed list is empty", (): void => {
		const { result } = renderHook(() => useDateSelector({ periodTypes: [], defaultPeriodType: "month" }));

		expect(result.current.periodType).toBe("month");
	});

	it("ends a range at a second day after its start, and keeps only the year for a day period", (): void => {
		const { result } = renderHook(() => useDateSelector({ defaultValue: { period: "day", operator: "between" }, allowRange: true }));
		act((): void => {
			result.current.handleDayClick(MARCH_10);
		});
		act((): void => {
			result.current.handleDayClick(MARCH_14);
		});
		expect(result.current.selectedDate).toEqual(MARCH_10);
		expect(result.current.selectedEndDate).toEqual(MARCH_14);

		const single = renderHook(() => useDateSelector({ defaultValue: { period: "day", operator: "is" } }));
		act((): void => {
			single.result.current.handlePeriodSelect(2025, 3);
		});
		expect(single.result.current.currentValue).toMatchObject({ period: "day", year: 2025 });
		expect(single.result.current.currentValue.month).toBeUndefined();
	});

	it("names weekdays in full when the short names are blank, starting the week on Monday", (): void => {
		render(<DateSelector defaultValue={DAY_OF_MARCH_14} weekStartsOn={MONDAY} i18n={{ weekdays: WEEKDAYS, weekdaysShort: BLANK_SHORT_WEEKDAYS }} />, {
			wrapper: UiKitTestProviders,
		});

		const headers = Array.from(document.querySelectorAll("thead th, [role=columnheader]")).map((header) => header.textContent);
		expect(headers.at(0)).toBe("Monday");
	});

	it("previews nothing when a day is hovered outside a range", (): void => {
		const onChange = vi.fn<(value: DateSelectorValue) => void>();
		render(<DateSelector defaultValue={DAY_OF_MARCH_14} onChange={onChange} />, { wrapper: UiKitTestProviders });
		const day = dayButton(MARCH_10);
		act((): void => {
			fireEvent.mouseEnter(day);
			fireEvent.mouseLeave(day);
		});

		expect(onChange).not.toHaveBeenCalled();
		expect(document.querySelector("[data-range-middle]")).toBeNull();
	});

	it("empties the field when cleared while typing, and leaves the field out on request", (): void => {
		render(<DateSelector defaultValue={DAY_OF_MARCH_14} />, { wrapper: UiKitTestProviders });
		const field = screen.getByRole("textbox");
		act((): void => {
			fireEvent.change(field, { target: { value: "03/1" } });
		});
		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: "Clear" }));
		});
		expect(field).toHaveProperty("value", "");
		cleanup();

		render(<DateSelector defaultValue={DAY_OF_MARCH_14} showInput={false} />, { wrapper: UiKitTestProviders });
		expect(screen.queryByRole("textbox")).toBeNull();
	});
});
