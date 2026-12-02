// @vitest-environment jsdom
// The calendar caption's single-dropdown layouts and its far clamp. A months-only caption has no bounds, so its months
// all sit in the shown month's year and the year is plain text; a years-only caption shows the month as text. A year
// whose shown month lies past the end lands on the last month in range.
import { cleanup, render, screen } from "@testing-library/react";
import { format } from "date-fns";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Calendar } from "../calendar";
import { calendarDropdownOptionTexts, chooseCalendarDropdownOption, stubResizeObserverForCalendarDropdowns } from "@workspace/ui/testing/calendar-dropdowns";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";

const MONTHS_PER_YEAR = 12;
const NOVEMBER = 10;
const MARCH = 2;
const MID_MONTH = 15;

beforeEach((): void => {
	stubResizeObserverForCalendarDropdowns();
});

afterEach((): void => {
	cleanup();
	vi.unstubAllGlobals();
});

describe("CalendarCaptionDropdowns layouts", () => {
	it("offers only the month as a dropdown, with every month open and the year as text", (): void => {
		render(<Calendar mode="single" captionLayout="dropdown-months" defaultMonth={new Date(2026, 3, 1)} />, { wrapper: UiKitTestProviders });

		expect(screen.queryByRole("combobox", { name: "Choose the Year" })).toBeNull();
		expect(screen.getByText("2026")).toBeTruthy();
		expect(calendarDropdownOptionTexts("Choose the Month")).toHaveLength(MONTHS_PER_YEAR);
		// Regression: with no bounds the caption once bounded itself to the shown month, so every other month was disabled.
		for (const option of screen.getAllByRole("option")) {
			expect(option.getAttribute("aria-disabled")).not.toBe("true");
		}
	});

	it("moves a months-only calendar to the chosen month", (): void => {
		const { container } = render(<Calendar mode="single" captionLayout="dropdown-months" defaultMonth={new Date(2026, 3, 1)} />, { wrapper: UiKitTestProviders });
		chooseCalendarDropdownOption("Choose the Month", "Nov");
		expect(container.querySelector(`button[data-day="${format(new Date(2026, NOVEMBER, MID_MONTH), "yyyy-MM-dd")}"]`)).not.toBeNull();
	});

	it("offers only the year as a dropdown, with the month as text", (): void => {
		render(<Calendar mode="single" captionLayout="dropdown-years" defaultMonth={new Date(2026, 3, 1)} />, { wrapper: UiKitTestProviders });

		expect(screen.queryByRole("combobox", { name: "Choose the Month" })).toBeNull();
		expect(screen.getByRole("combobox", { name: "Choose the Year" })).toBeTruthy();
		expect(screen.getByText("Apr")).toBeTruthy();
	});
});

describe("CalendarCaptionDropdowns far clamp", () => {
	it("lands a chosen year whose month is past the end on the last month in range", (): void => {
		const { container } = render(<Calendar mode="single" defaultMonth={new Date(2025, NOVEMBER, 1)} startMonth={new Date(2024, 0, 1)} endMonth={new Date(2026, MARCH, 1)} />, {
			wrapper: UiKitTestProviders,
		});
		chooseCalendarDropdownOption("Choose the Year", "2026");
		expect(container.querySelector(`button[data-day="${format(new Date(2026, MARCH, MID_MONTH), "yyyy-MM-dd")}"]`)).not.toBeNull();
	});
});
