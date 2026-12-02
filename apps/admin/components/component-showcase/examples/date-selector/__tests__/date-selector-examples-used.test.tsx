// @vitest-environment jsdom
// The date selector examples' apply and cancel flows: a picked day shows on the trigger once applied, Cancel drops
// the draft, and the dialog's Apply with nothing picked keeps the placeholder.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, describe, expect, it } from "vitest";

import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

import { debugView } from "../date-selector-1";
import { DateSelector2Example } from "../date-selector-2";
import { DateSelector3Example } from "../date-selector-3";
import { DateSelector4Example } from "../date-selector-4";

/** A whole-year value's year. */
const SAMPLE_YEAR = 2025;

afterEach((): void => {
	cleanup();
});

function click(element: HTMLElement): void {
	act((): void => {
		fireEvent.click(element);
	});
}

/** Picks the first day the open selector shows. */
function pickADay(): void {
	const day = document.querySelector<HTMLButtonElement>("button[data-day]:not([disabled])");
	if (day === null) {
		throw new Error("no day to pick");
	}
	click(day);
}

describe("date selector 1 debug view", () => {
	it("prints a single day's start alone, and a range's both ends", () => {
		const day = new Date("2025-10-05T00:00:00");
		const later = new Date("2025-10-09T00:00:00");

		expect(debugView({ period: "day", operator: "is", startDate: day })).toEqual({ period: "day", operator: "is", startDate: "10/05/2025" });
		expect(debugView({ period: "day", operator: "between", startDate: day, endDate: later })).toEqual({
			period: "day",
			operator: "between",
			startDate: "10/05/2025",
			endDate: "10/09/2025",
		});
		expect(debugView({ period: "year", operator: "is", year: SAMPLE_YEAR })).toEqual({ period: "year", operator: "is", year: SAMPLE_YEAR });
	});
});

describe("date selector examples, used", () => {
	installJsdomUiShims();

	it("applies a picked day to the popover's trigger, and Cancel drops a later draft", () => {
		render(<DateSelector2Example />, { wrapper: UiKitTestProviders });
		const trigger = screen.getByRole("button", { name: /Select a date/u });

		click(trigger);
		pickADay();
		click(screen.getByRole("button", { name: "Apply" }));
		const applied = trigger.textContent;
		expect(applied).not.toContain("Select a date");

		click(trigger);
		pickADay();
		click(screen.getByRole("button", { name: "Cancel" }));
		expect(trigger.textContent).toBe(applied);
	});

	it("keeps the dialog's placeholder when Apply has nothing picked, and applies a picked day", () => {
		render(<DateSelector3Example />, { wrapper: UiKitTestProviders });
		const trigger = screen.getByRole("button", { name: /Select a date/u });

		click(trigger);
		click(screen.getByRole("button", { name: "Apply" }));
		expect(trigger.textContent).toContain("Select a date");

		click(trigger);
		pickADay();
		click(screen.getByRole("button", { name: "Apply" }));
		expect(trigger.textContent).not.toContain("Select a date");
	});

	it("switches the selector's language from its menu", () => {
		render(<DateSelector4Example />, { wrapper: UiKitTestProviders });

		click(screen.getByRole("button", { name: /Français/u }));
		click(screen.getByRole("menuitem", { name: /Deutsch/u }));

		expect(screen.getByRole("button", { name: /Datum auswählen/u })).toBeTruthy();
	});

	it("applies a picked day in the chosen language, and Cancel closes", () => {
		render(<DateSelector4Example />, { wrapper: UiKitTestProviders });
		const trigger = screen.getByRole("button", { name: /Sélectionner une date/u });

		click(trigger);
		pickADay();
		click(screen.getByRole("button", { name: "Appliquer" }));
		expect(trigger.textContent).not.toContain("Sélectionner une date");

		click(trigger);
		click(screen.getByRole("button", { name: "Annuler" }));
		expect(trigger.textContent).not.toContain("Sélectionner une date");
	});
});
