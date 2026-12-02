// @vitest-environment jsdom
// The two playground examples with a Settings popover (the gantt's and the event calendar's), used setting by
// setting: every tab opened, every switch flipped both ways, every radio and every option of every select picked,
// then "Reset to defaults". The sweep stops after a bounded number of presses, so it never reaches the last tabs.
import { format } from "node:util";

import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import type * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { EventCalendar1Example } from "@/components/component-showcase/examples/event-calendar/event-calendar-1";
import { Gantt1Example } from "@/components/component-showcase/examples/gantt/gantt-1";
import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

/** A playground re-renders its whole calendar on each setting: give the walk room. */
const WALK_TIMEOUT_MS = 60_000;

/** One argument of a `console.error` call. */
type LoggedPart = string | number | boolean | bigint | symbol | object | null | undefined;

function press(element: HTMLElement): void {
	act((): void => {
		element.focus();
	});
	fireEvent.click(element);
}

/** The open settings popover. */
function panel(): HTMLElement {
	return screen.getByRole("dialog");
}

/** Picks each option of the select at `index` in the panel, reopening it for every pick. */
function pickEveryOption(index: number): void {
	const optionCount = (): number => screen.queryAllByRole("option").length;
	const trigger = (): HTMLElement => {
		const found = within(panel()).getAllByRole("combobox").at(index);
		if (found === undefined) {
			throw new Error(`no select ${String(index)} in the settings`);
		}
		return found;
	};
	press(trigger());
	const total = optionCount();
	for (let option = 0; option < total; option += 1) {
		if (option > 0) {
			press(trigger());
		}
		const choice = screen.queryAllByRole("option").at(option);
		if (choice !== undefined) {
			fireEvent.click(choice);
		}
	}
}

/** Opens the settings and uses every control on every tab, then resets. */
function useEverySetting(): void {
	press(screen.getByRole("button", { name: /Settings/u }));
	const tabCount = within(panel()).getAllByRole("tab").length;
	for (let tab = 0; tab < tabCount; tab += 1) {
		const tabButton = within(panel()).getAllByRole("tab").at(tab);
		if (tabButton === undefined) {
			continue;
		}
		press(tabButton);
		for (const role of ["switch", "checkbox"]) {
			for (const control of within(panel()).queryAllByRole(role)) {
				press(control);
				press(control);
			}
		}
		for (const radio of within(panel()).queryAllByRole("radio")) {
			press(radio);
		}
		const selects = within(panel()).queryAllByRole("combobox").length;
		for (let select = 0; select < selects; select += 1) {
			pickEveryOption(select);
		}
	}
	press(within(panel()).getByRole("button", { name: "Reset to defaults" }));
}

describe("the playground examples' settings", () => {
	installJsdomUiShims();
	let logged: string[] = [];

	beforeEach((): void => {
		logged = [];
		vi.spyOn(console, "error").mockImplementation((...parts: readonly LoggedPart[]): void => {
			logged.push(format(...parts));
		});
	});

	afterEach((): void => {
		cleanup();
		vi.restoreAllMocks();
	});

	it.each([
		["gantt", Gantt1Example],
		["event calendar", EventCalendar1Example],
	])(
		"the %s keeps drawing through every setting and back to the defaults",
		(_name: string, Example: () => React.JSX.Element): void => {
			const { container } = render(<Example />, { wrapper: UiKitTestProviders });

			useEverySetting();

			expect(container.childElementCount).toBeGreaterThan(0);
			expect(logged).toEqual([]);
		},
		WALK_TIMEOUT_MS,
	);
});
