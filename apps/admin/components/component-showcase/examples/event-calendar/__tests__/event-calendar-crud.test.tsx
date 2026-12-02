// @vitest-environment jsdom
// The event calendar's create, edit and delete example (c-event-calendar-3), used through its dialog: a new event
// named, coloured, moved, lengthened and made all-day, then created; an existing event opened, renamed and saved;
// the same event deleted.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, describe, expect, it } from "vitest";

import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

import { EventCalendar3Example } from "../event-calendar-3";

afterEach((): void => {
	cleanup();
});

function dialog(): HTMLElement {
	return screen.getByRole("dialog");
}

/** Opens the select labelled `name` in the dialog and picks its last option. */
function pickLast(name: string): void {
	fireEvent.click(within(dialog()).getByRole("combobox", { name }));
	const options = screen.getAllByRole("option");
	const last = options.at(options.length - 1);
	if (last === undefined) {
		throw new Error(`${name} offers no option`);
	}
	// Base UI commits an option on the pointer press that precedes the click.
	act((): void => {
		fireEvent.pointerDown(last, { pointerType: "mouse" });
		fireEvent.click(last);
	});
}

/** The first event on the calendar named `title`. */
function eventNamed(title: string): HTMLElement {
	const [event] = screen.getAllByText(title);
	if (event === undefined) {
		throw new Error(`no event named ${title}`);
	}
	return event;
}

describe("the event calendar's create, edit and delete example", () => {
	installJsdomUiShims();

	it("creates an event from Add event, with every field of the form changed", async () => {
		render(<EventCalendar3Example />, { wrapper: UiKitTestProviders });

		fireEvent.click(screen.getByRole("button", { name: /Add event/u }));
		expect(within(dialog()).getByRole("button", { name: "Create event" })).toHaveProperty("disabled", true);
		fireEvent.change(within(dialog()).getByLabelText("Title"), { target: { value: "  Launch party  " } });
		const [, secondTone] = within(dialog()).getAllByRole("button", { pressed: false });
		fireEvent.click(secondTone ?? dialog());
		pickLast("Start");
		pickLast("Duration");
		expect(within(dialog()).getByRole("combobox", { name: "Start" }).textContent).not.toBe("");
		fireEvent.click(within(dialog()).getByRole("button", { name: "Create event" }));

		await waitFor((): void => {
			expect(screen.queryByRole("dialog")).toBeNull();
		});
		expect(screen.getAllByText("Launch party").length).toBeGreaterThan(0);

		fireEvent.click(screen.getByRole("button", { name: /Add event/u }));
		fireEvent.change(within(dialog()).getByLabelText("Title"), { target: { value: "Offsite" } });
		act((): void => {
			fireEvent.click(within(dialog()).getByRole("switch"));
		});
		fireEvent.click(within(dialog()).getByRole("button", { name: "Create event" }));
		await waitFor((): void => {
			expect(screen.getAllByText("Offsite").length).toBeGreaterThan(0);
		});
	});

	it("starts a new event on the month cell chosen with Enter", async () => {
		render(<EventCalendar3Example />, { wrapper: UiKitTestProviders });
		const [cell] = Array.from(document.querySelectorAll<HTMLElement>("[data-slot=event-calendar-month-cell]"));

		act((): void => {
			fireEvent.keyDown(cell ?? document.body, { key: "Enter" });
		});

		const form = await screen.findByRole("dialog");
		expect(within(form).getByRole("button", { name: "Create event" })).toHaveProperty("disabled", true);
	});

	it("renames an event, then deletes it", async () => {
		render(<EventCalendar3Example />, { wrapper: UiKitTestProviders });

		fireEvent.click(eventNamed("Project kickoff"));
		const title = within(await screen.findByRole("dialog")).getByLabelText("Title");
		fireEvent.change(title, { target: { value: "Kickoff, moved" } });
		fireEvent.click(within(dialog()).getByRole("button", { name: "Save changes" }));
		await waitFor((): void => {
			expect(screen.getAllByText("Kickoff, moved").length).toBeGreaterThan(0);
		});

		fireEvent.click(eventNamed("Kickoff, moved"));
		fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Delete" }));
		await waitFor((): void => {
			expect(screen.queryByText("Kickoff, moved")).toBeNull();
		});
	});
});
