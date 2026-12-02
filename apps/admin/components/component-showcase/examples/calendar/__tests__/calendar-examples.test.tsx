// @vitest-environment jsdom
import { fireEvent, render, screen, within } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";
import { Calendar12Example } from "@/components/component-showcase/examples/calendar/calendar-12";
import { Calendar13Example } from "@/components/component-showcase/examples/calendar/calendar-13";
import { Calendar15Example } from "@/components/component-showcase/examples/calendar/calendar-15";
import { Calendar16Example } from "@/components/component-showcase/examples/calendar/calendar-16";
import { Calendar19Example } from "@/components/component-showcase/examples/calendar/calendar-19";
import { Calendar24Example } from "@/components/component-showcase/examples/calendar/calendar-24";
import { Calendar28Example } from "@/components/component-showcase/examples/calendar/calendar-28";
import { Calendar29Example } from "@/components/component-showcase/examples/calendar/calendar-29";
import { Calendar30Example } from "@/components/component-showcase/examples/calendar/calendar-30";

/** The examples are relative to today: pin it to Monday 15 June 2026 (`Date` months are 0-based). */
const JUNE = 5;
const PINNED_TODAY = new Date(2026, JUNE, 15, 9, 30);

/** react-day-picker names each day button by its full date ("Monday, June 15th, 2026", plus ", selected" / "Today, …"). */
function dayButton(namePart: RegExp): HTMLElement {
	return screen.getByRole("button", { name: namePart });
}

describe("Calendar example interactions", (): void => {
	installJsdomUiShims();

	beforeEach((): void => {
		vi.useFakeTimers({ toFake: ["Date"] });
		vi.setSystemTime(PINNED_TODAY);
	});

	afterEach((): void => {
		vi.useRealTimers();
	});

	it("jumps back to and selects today from the Today button", (): void => {
		render(<Calendar12Example />, { wrapper: UiKitTestProviders });
		// The sample selection is four weeks back, on 18 May.
		expect(dayButton(/May 18th, 2026/).getAttribute("data-selected-single")).toBe("true");

		fireEvent.click(screen.getByRole("button", { name: "Today" }));

		expect(dayButton(/June 15th, 2026/).getAttribute("data-selected-single")).toBe("true");
		expect(screen.queryByRole("button", { name: /May 18th, 2026/ })).toBeNull();
	});

	it("moves to the month picked in the year view", (): void => {
		render(<Calendar13Example />, { wrapper: UiKitTestProviders });

		fireEvent.click(screen.getByRole("button", { name: /June 2026/ }));
		fireEvent.click(screen.getByRole("button", { name: "2030" }));
		fireEvent.click(screen.getByRole("button", { name: "Mar" }));

		expect(screen.getByRole("button", { name: /March 2030/ }).getAttribute("aria-expanded")).toBe("false");
		expect(screen.queryByRole("button", { name: "2030" })).toBeNull();
		expect(dayButton(/March 20th, 2030/)).toBeTruthy();
	});

	it("keeps the preset calendar's day when the picked day is pressed again", (): void => {
		render(<Calendar15Example />, { wrapper: UiKitTestProviders });
		const today = dayButton(/June 15th, 2026/);
		expect(today.getAttribute("data-selected-single")).toBe("true");

		fireEvent.click(today);

		expect(dayButton(/June 15th, 2026/).getAttribute("data-selected-single")).toBe("true");
	});

	it("asks for a date again once the meeting's picked day is pressed a second time", (): void => {
		render(<Calendar19Example />, { wrapper: UiKitTestProviders });
		expect(screen.queryByText("Select a date and time for your meeting.")).toBeNull();

		const day = dayButton(/June 26th, 2026/);
		fireEvent.click(day);
		fireEvent.click(day);

		expect(screen.getByText("Select a date and time for your meeting.")).toBeTruthy();
	});

	it("marks the shown month in its year, goes back to the years, and closes the year view from the caption", (): void => {
		render(<Calendar13Example />, { wrapper: UiKitTestProviders });
		const caption = screen.getByRole("button", { name: /June 2026/ });

		fireEvent.click(caption);
		fireEvent.click(screen.getByRole("button", { name: "2026" }));
		expect(screen.getByRole("button", { name: "Jun" }).getAttribute("data-active")).toBe("true");

		// The back button is named by the year it leaves.
		fireEvent.click(screen.getByRole("button", { name: "2026" }));
		expect(screen.queryByRole("button", { name: "Jun" })).toBeNull();

		fireEvent.click(caption);
		expect(caption.getAttribute("aria-expanded")).toBe("false");
		expect(screen.queryByRole("button", { name: "2030" })).toBeNull();
	});

	it("shows the date picked in the popover on the trigger", (): void => {
		render(<Calendar24Example />, { wrapper: UiKitTestProviders });
		const trigger = screen.getByRole("button", { name: /Pick a date/ });

		fireEvent.click(trigger);
		const popover = screen.getByRole("dialog");
		fireEvent.click(within(popover).getByRole("button", { name: /June 20th, 2026/ }));

		expect(trigger.textContent).toContain("June 20th, 2026");
	});

	it("keeps a one-day preset range when its only day is pressed again", (): void => {
		render(<Calendar16Example />, { wrapper: UiKitTestProviders });
		fireEvent.click(screen.getByRole("button", { name: "Today" }));
		expect(dayButton(/June 15th, 2026/).getAttribute("data-range-start")).toBe("true");

		fireEvent.click(dayButton(/June 15th, 2026/));

		expect(dayButton(/June 15th, 2026/).getAttribute("data-range-start")).toBe("true");
	});

	it("keeps the popover preset date when the picked day is pressed again", (): void => {
		render(<Calendar28Example />, { wrapper: UiKitTestProviders });
		const trigger = screen.getByRole("button", { name: /Jun 15, 2026/ });

		fireEvent.click(trigger);
		fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: /June 15th, 2026/ }));

		expect(trigger.textContent).toContain("Jun 15, 2026");
	});

	it("prompts for a date and time once the picked day is pressed again", (): void => {
		render(<Calendar30Example />, { wrapper: UiKitTestProviders });
		const trigger = screen.getByRole("button", { name: /June 12th, 2026/ });

		fireEvent.click(trigger);
		fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: /June 12th, 2026/ }));

		expect(trigger.textContent).toContain("Pick a date and time");
	});

	it("keeps the popover's one-day range when its only day is pressed again", (): void => {
		render(<Calendar29Example />, { wrapper: UiKitTestProviders });
		const trigger = screen.getByRole("button", { name: /Jun 09, 2026 - Jun 15, 2026/ });

		fireEvent.click(trigger);
		const popover = screen.getByRole("dialog");
		fireEvent.click(within(popover).getByRole("button", { name: "Today" }));
		fireEvent.click(within(popover).getByRole("button", { name: /June 15th, 2026/ }));

		expect(trigger.textContent).toContain("Jun 15, 2026 - Jun 15, 2026");
	});
});
