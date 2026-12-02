// @vitest-environment jsdom
// The year-view date picker: the caption opens a grid of years, a year opens its months, a month goes back to its
// days, the year's own button goes back to the years, the caption closes the view from anywhere in it, and a picked
// day pressed again clears the date.
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, describe, expect, it } from "vitest";

import { Calendar26Example } from "@/components/component-showcase/examples/calendar/calendar-26";
import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

afterEach((): void => {
	cleanup();
});

function press(element: HTMLElement): void {
	act((): void => {
		fireEvent.click(element);
	});
}

function popup(): HTMLElement {
	const found = document.querySelector<HTMLElement>("[data-slot=popover-content]");
	if (found === null) {
		throw new Error("the picker is closed");
	}
	return found;
}

/** The caption button: the shown month and year, which opens and closes the year view. */
function caption(): HTMLElement {
	const found = popup().querySelector<HTMLElement>("button[aria-expanded]");
	if (found === null) {
		throw new Error("no caption button");
	}
	return found;
}

describe("Calendar26Example", (): void => {
	installJsdomUiShims();

	it("walks from the caption to a year, a month and back, and clears a date pressed twice", (): void => {
		render(<Calendar26Example />, { wrapper: UiKitTestProviders });
		const thisYear = String(new Date().getFullYear());
		press(screen.getByRole("button", { name: /\d{4}/u }));

		press(caption());
		expect(caption().getAttribute("aria-expanded")).toBe("true");
		press(within(popup()).getByRole("button", { name: thisYear }));
		press(within(popup()).getByRole("button", { name: "Mar" }));
		expect(caption().getAttribute("aria-expanded")).toBe("false");
		expect(caption().textContent).toContain("March");

		// Into a year's months, back to the years, then the caption closes the view from inside a year.
		press(caption());
		press(within(popup()).getByRole("button", { name: thisYear }));
		press(within(popup()).getByRole("button", { name: thisYear }));
		press(within(popup()).getByRole("button", { name: thisYear }));
		press(caption());
		expect(caption().getAttribute("aria-expanded")).toBe("false");

		// A day picked, then pressed again, clears the date.
		const tenthOfMarch = (): HTMLElement => {
			const day = popup().querySelector<HTMLElement>(`button[data-day="${thisYear}-03-10"]`);
			if (day === null) {
				throw new Error("March 10 is not on screen");
			}
			return day;
		};
		press(tenthOfMarch());
		expect(screen.getByRole("button", { name: `Mar 10, ${thisYear}`, hidden: true })).toBeTruthy();
		press(tenthOfMarch());
		expect(screen.getByRole("button", { name: /Pick a date/u, hidden: true })).toBeTruthy();
	});
});
