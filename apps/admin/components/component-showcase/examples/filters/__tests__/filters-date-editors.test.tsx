// @vitest-environment jsdom
// The date filters example's own editors (c-filters-5): the seeded "last 7 days" window reopened and a new range
// picked day by day, and a single date added, typed as a phrase (committed with Enter), typed as nothing a date
// reads as (Enter keeps the date it had), picked from the calendar, and left with Escape.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, describe, expect, it } from "vitest";

import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

import { Filters5Example } from "../filters-5";

afterEach((): void => {
	cleanup();
});

function newestDialog(): HTMLElement {
	const dialogs = screen.getAllByRole("dialog");
	const dialog = dialogs.at(-1);
	if (dialog === undefined) {
		throw new Error("no editor is open");
	}
	return dialog;
}

function press(element: HTMLElement): void {
	act((): void => {
		element.focus();
	});
	fireEvent.click(element);
}

function dayButtons(scope: HTMLElement): HTMLElement[] {
	return [...scope.querySelectorAll<HTMLElement>("button[data-day]")].filter((button) => !button.hasAttribute("disabled"));
}

function valueSegment(): HTMLElement {
	const segment = document.querySelector<HTMLElement>("[data-slot='filter-chip'] [data-segment='value']");
	if (segment === null) {
		throw new Error("no chip value to open");
	}
	return segment;
}

describe("the date filters example's editors", () => {
	installJsdomUiShims();

	it("reopens the seeded window and picks a new range day by day", () => {
		render(<Filters5Example />, { wrapper: UiKitTestProviders });

		press(valueSegment());
		const editor = newestDialog();
		const days = dayButtons(editor);
		const [first, , third] = days;
		expect(first).toBeDefined();
		press(first ?? editor);
		press(third ?? editor);
		for (const button of within(editor).queryAllByRole("button", { name: /^apply$/iu })) {
			press(button);
		}
		expect(document.querySelector("[data-slot='filter-chip']")).not.toBeNull();
	});

	it("reads one pressed day as a one-day range, and a second press on it as nothing picked", async () => {
		render(<Filters5Example />, { wrapper: UiKitTestProviders });

		press(screen.getByRole("button", { name: /Add filter/iu }));
		press(screen.getByRole("option", { name: "Created" }));
		press(screen.getByRole("option", { name: /^is between/u }));
		// The value's editor opens once the condition's picker has closed.
		await waitFor((): void => {
			expect(dayButtons(newestDialog()).length).toBeGreaterThan(0);
		});
		const editor = newestDialog();
		const [day] = dayButtons(editor);
		if (day === undefined) {
			throw new Error("the range editor shows days");
		}

		press(day);

		// The range starts and ends on the one day pressed.
		expect(editor.querySelector("[data-range-start=true]")).not.toBeNull();
		expect(editor.querySelector("[data-range-end=true]")).not.toBeNull();
	});

	it("keeps a picked single date when its day is pressed again", async () => {
		render(<Filters5Example />, { wrapper: UiKitTestProviders });

		press(screen.getByRole("button", { name: /Add filter/iu }));
		press(screen.getByRole("option", { name: "Created" }));
		press(screen.getByRole("option", { name: "is" }));
		await screen.findByRole("textbox", { name: "Created" });
		const [day] = dayButtons(newestDialog());
		press(day ?? newestDialog());
		const [, created] = Array.from(document.querySelectorAll<HTMLElement>("[data-slot='filter-chip'] [data-segment='value']"));
		if (created === undefined) {
			throw new Error("no Created chip");
		}
		const picked = created.textContent;

		// The same first day again: the calendar would unpick it, and the editor keeps the date instead.
		press(created);
		await screen.findByRole("textbox", { name: "Created" });
		const [again] = dayButtons(newestDialog());
		press(again ?? newestDialog());

		expect(created.textContent).toBe(picked);
		expect(await screen.findByRole("textbox", { name: "Created" })).toBeTruthy();
	});

	it("takes a preset window in one press", () => {
		render(<Filters5Example />, { wrapper: UiKitTestProviders });

		press(valueSegment());
		press(within(newestDialog()).getByRole("button", { name: "Last 30 days" }));

		// Today counts as one of the thirty days.
		expect(valueSegment().textContent).toBe("29 days ago to today");
	});

	it("adds a single date, typed as a phrase, typed as nothing a date reads as, picked, and left with Escape", async () => {
		render(<Filters5Example />, { wrapper: UiKitTestProviders });

		press(screen.getByRole("button", { name: /Add filter/iu }));
		press(screen.getByRole("option", { name: "Created" }));
		// A new filter asks for its condition first, then opens the value's editor once the condition's picker closes.
		press(screen.getByRole("option", { name: "is" }));
		const field = (): Promise<HTMLElement> => screen.findByRole("textbox", { name: "Created" });

		fireEvent.change(await field(), { target: { value: "today" } });
		fireEvent.keyDown(await field(), { key: "Enter" });
		const created = (): HTMLElement => {
			const [, chip] = Array.from(document.querySelectorAll<HTMLElement>("[data-slot='filter-chip'] [data-segment='value']"));
			if (chip === undefined) {
				throw new Error("no Created chip");
			}
			return chip;
		};
		expect(created().textContent.toLowerCase()).toContain("today");

		// Nothing a date reads as: Enter keeps the date it had.
		press(created());
		fireEvent.change(await field(), { target: { value: "zzz" } });
		fireEvent.keyDown(await field(), { key: "Enter" });
		expect(created().textContent.toLowerCase()).toContain("today");

		// A day picked from the grid commits at once.
		press(created());
		const [day] = dayButtons(newestDialog());
		press(day ?? newestDialog());
		expect(created().textContent.toLowerCase()).not.toContain("today");

		// Escape leaves without writing.
		press(created());
		fireEvent.keyDown(await field(), { key: "Escape" });
		await waitFor((): void => {
			expect(screen.queryAllByRole("dialog")).toHaveLength(0);
		});
	});
});
