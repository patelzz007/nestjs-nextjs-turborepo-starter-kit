// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { stubResizeObserverForCalendarDropdowns } from "@workspace/ui/testing/calendar-dropdowns";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { format } from "date-fns";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DateSelector, type DateSelectorValue } from "../date-selector";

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
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

function dayButton(date: Date): HTMLButtonElement {
	const button = document.querySelector<HTMLButtonElement>(`button[data-day="${format(date, "yyyy-MM-dd")}"]`);
	if (button === null) {
		throw new Error(`No day button for ${date.toDateString()}`);
	}
	return button;
}

function selectTab(name: string): void {
	act((): void => {
		fireEvent.click(screen.getByRole("tab", { name }));
	});
}

describe("DateSelector month position", () => {
	it("points back to today from a later month and forward from an earlier one, and hides it on today's month", (): void => {
		vi.useFakeTimers({ toFake: ["Date"] });
		vi.setSystemTime(new Date(2026, 0, 10));
		render(<DateSelector showTwoMonths={false} defaultValue={{ period: "day", operator: "is", startDate: new Date(2026, 2, 14) }} />, { wrapper: UiKitTestProviders });
		fireEvent.click(screen.getByRole("button", { name: "Today" }));
		expect(screen.queryByRole("button", { name: "Today" })).toBeNull();
		fireEvent.click(screen.getByRole("button", { name: "Previous month" }));
		expect(screen.getByRole("button", { name: "Today" })).toBeTruthy();
	});
});

describe("DateSelector ranges in progress", () => {
	it("previews a day range under the pointer and drops the preview when it leaves", (): void => {
		vi.useFakeTimers({ toFake: ["Date"] });
		vi.setSystemTime(new Date(2026, 2, 1));
		render(<DateSelector showTwoMonths={false} defaultValue={{ period: "day", operator: "between" }} />, { wrapper: UiKitTestProviders });
		fireEvent.click(dayButton(new Date(2026, 2, 10)));
		const hovered = dayButton(new Date(2026, 2, 12));
		fireEvent.mouseOver(hovered);
		expect(dayButton(new Date(2026, 2, 11)).getAttribute("data-range-middle")).toBe("true");
		fireEvent.mouseLeave(hovered);
		expect(dayButton(new Date(2026, 2, 11)).getAttribute("data-range-middle")).toBe("false");
	});

	it("follows a controlled value the parent changes (react-day-picker ignores `selected` updates without `onSelect`)", (): void => {
		const march = (day: number): DateSelectorValue => ({ period: "day", operator: "is", startDate: new Date(2026, 2, day) });
		const { rerender } = render(<DateSelector showTwoMonths={false} value={march(14)} />, { wrapper: UiKitTestProviders });
		expect(dayButton(new Date(2026, 2, 14)).getAttribute("data-selected-single")).toBe("true");
		rerender(<DateSelector showTwoMonths={false} value={march(20)} />);
		expect(dayButton(new Date(2026, 2, 20)).getAttribute("data-selected-single")).toBe("true");
		expect(dayButton(new Date(2026, 2, 14)).getAttribute("data-selected-single")).not.toBe("true");
	});

	it("washes the months and years between the two ends of a range", (): void => {
		render(<DateSelector minYear={2024} maxYear={2026} defaultValue={{ period: "month", operator: "between" }} />, { wrapper: UiKitTestProviders });
		const year2025 = within(screen.getByRole("group", { name: "2025" }));
		fireEvent.click(year2025.getByRole("button", { name: "Jan" }));
		fireEvent.click(year2025.getByRole("button", { name: "Jun" }));
		expect(year2025.getByRole("button", { name: "Mar" }).className).toContain("bg-accent");
		expect(year2025.getByRole("button", { name: "Jan" }).className).not.toContain("bg-accent dark:bg-accent/60");

		selectTab("Year");
		fireEvent.click(screen.getByRole("button", { name: "2024" }));
		fireEvent.click(screen.getByRole("button", { name: "2026" }));
		expect(screen.getByRole("button", { name: "2025" }).className).toContain("bg-accent");
		expect(screen.getByRole("button", { name: "2024" }).className).not.toContain("bg-accent dark:bg-accent/60");
	});
});
