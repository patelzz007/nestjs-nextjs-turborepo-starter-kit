// @vitest-environment jsdom
// The comboboxes' empty and edge states: each single combobox's trigger prompts while its value is empty, the lead
// picker's first row clears its lead, the multi-select lists its frameworks, the member search reaches its "No members"
// row, the assignee picker's "No assignee" row unassigns, and the due-date picker counts to the month's end on an
// ordinary day and keeps Confirm inert once its day is unpicked.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Combobox, ComboboxCollection, ComboboxContent, ComboboxInput, ComboboxList } from "@workspace/ui/components/combobox";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, describe, expect, it, vi } from "vitest";

import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

import { CountryTriggerLabel } from "../combobox-10";
import { Combobox13Example, renderFrameworkItem } from "../combobox-13";
import { MemberTriggerLabel } from "../combobox-16";
import { StatusTriggerLabel } from "../combobox-21";
import { PriorityTriggerLabel } from "../combobox-22";
import { Combobox23Example, LeadTrigger } from "../combobox-23";
import { Combobox24Example } from "../combobox-24";
import { Combobox25Example } from "../combobox-25";
import { Combobox28Example } from "../combobox-28";

/** Wednesday 13 May 2026: neither the end of its week nor of its month. */
const ORDINARY_WEDNESDAY = new Date(2026, 4, 13, 12, 0, 0);

afterEach((): void => {
	cleanup();
	vi.useRealTimers();
});

function pressOption(option: HTMLElement): void {
	act((): void => {
		fireEvent.pointerDown(option, { pointerType: "mouse" });
		fireEvent.click(option);
	});
}

function openFirstCombobox(): HTMLElement {
	const [trigger] = screen.getAllByRole("combobox");
	if (trigger === undefined) {
		throw new Error("the example has a combobox");
	}
	act((): void => {
		fireEvent.click(trigger);
	});
	return trigger;
}

describe("single combobox triggers with an empty value", (): void => {
	it("prompts for what is missing", (): void => {
		render(
			<>
				<CountryTriggerLabel country={null} />
				<MemberTriggerLabel member={null} />
				<StatusTriggerLabel status={null} />
				<PriorityTriggerLabel priority={null} />
				<LeadTrigger lead={null} />
			</>,
			{ wrapper: UiKitTestProviders },
		);

		for (const prompt of ["Select a country", "Select a member", "Set status", "Set priority", "No lead"]) {
			expect(screen.getByText(prompt)).toBeTruthy();
		}
	});
});

describe("combobox edge states", (): void => {
	installJsdomUiShims();

	it("narrows the lead list to the search", (): void => {
		render(<Combobox23Example />, { wrapper: UiKitTestProviders });
		openFirstCombobox();

		act((): void => {
			fireEvent.change(screen.getByPlaceholderText("Select lead"), { target: { value: "Salma" } });
		});

		expect(screen.getByRole("option", { name: /Salma Rahman/u })).toBeTruthy();
		expect(screen.queryByRole("option", { name: /Jonas Meyer/u })).toBeNull();
	});

	it("clears the lead from the picker's first row", (): void => {
		render(<Combobox23Example />, { wrapper: UiKitTestProviders });
		const trigger = openFirstCombobox();
		const [first] = screen.getAllByRole("option");
		if (first === undefined) {
			throw new Error("the lead list has rows");
		}
		pressOption(first);

		expect(trigger.textContent).toContain("No lead");
	});

	it("keeps the disabled multi-select shut, and draws a framework row by its name", (): void => {
		render(<Combobox13Example />, { wrapper: UiKitTestProviders });
		expect(screen.queryByRole("option")).toBeNull();
		cleanup();

		render(
			<Combobox items={["Astro"]} defaultOpen>
				<ComboboxInput placeholder="Frameworks" />
				<ComboboxContent>
					<ComboboxList>
						<ComboboxCollection>{renderFrameworkItem}</ComboboxCollection>
					</ComboboxList>
				</ComboboxContent>
			</Combobox>,
			{ wrapper: UiKitTestProviders },
		);

		expect(screen.getByRole("option", { name: "Astro" })).toBeTruthy();
	});

	it("filters the people by name and the No members row by its own words", (): void => {
		render(<Combobox24Example />, { wrapper: UiKitTestProviders });
		openFirstCombobox();
		const search = screen.getByPlaceholderText("Select members");

		act((): void => {
			fireEvent.change(search, { target: { value: "Noah" } });
		});
		expect(screen.getByRole("option", { name: /Noah Foster/u })).toBeTruthy();
		expect(screen.queryByRole("option", { name: /Grace Collins/u })).toBeNull();
		expect(screen.queryByRole("option", { name: /No members/u })).toBeNull();

		act((): void => {
			fireEvent.change(search, { target: { value: "clear" } });
		});
		expect(screen.getByRole("option", { name: /No members/u })).toBeTruthy();
		expect(screen.queryByRole("option", { name: /Noah Foster/u })).toBeNull();
	});

	it("unassigns with No assignee", (): void => {
		render(<Combobox28Example />, { wrapper: UiKitTestProviders });
		const trigger = openFirstCombobox();
		pressOption(screen.getByRole("option", { name: /Emma Carter/u }));
		expect(trigger.textContent).toContain("Emma Carter");

		openFirstCombobox();
		pressOption(screen.getByRole("option", { name: /No assignee/u }));

		expect(trigger.textContent).toContain("No assignee");
	});

	it("finds an assignee by their search words, and No assignee by its own", (): void => {
		render(<Combobox28Example />, { wrapper: UiKitTestProviders });
		openFirstCombobox();
		const search = screen.getByPlaceholderText("Select assignee");

		act((): void => {
			fireEvent.change(search, { target: { value: "backend" } });
		});
		expect(screen.getByRole("option", { name: /Ryan Mitchell/u })).toBeTruthy();
		expect(screen.queryByRole("option", { name: /Emma Carter/u })).toBeNull();

		act((): void => {
			fireEvent.change(search, { target: { value: "unassigned" } });
		});
		expect(screen.getByRole("option", { name: /No assignee/u })).toBeTruthy();
		expect(screen.queryByRole("option", { name: /Ryan Mitchell/u })).toBeNull();
	});

	it("counts to this month's end on an ordinary day", (): void => {
		vi.useFakeTimers({ toFake: ["Date"] });
		vi.setSystemTime(ORDINARY_WEDNESDAY);
		render(<Combobox25Example />, { wrapper: UiKitTestProviders });
		act((): void => {
			fireEvent.click(screen.getByRole("combobox", { name: "Open options" }));
		});

		expect(screen.getByRole("option", { name: /^End of month/u }).textContent).toContain("31/05/2026");
	});

	it("keeps Confirm inert once the custom day is unpicked", async (): Promise<void> => {
		render(<Combobox25Example />, { wrapper: UiKitTestProviders });
		act((): void => {
			fireEvent.click(screen.getByRole("combobox", { name: "Open options" }));
		});
		act((): void => {
			fireEvent.click(screen.getByRole("option", { name: /^Custom date/u }));
		});
		const dialog = await screen.findByRole("dialog", { name: "Pick a date" });
		const picked = dialog.querySelector<HTMLElement>("[data-selected-single=true]");
		if (picked === null) {
			throw new Error("the calendar opens on a picked day");
		}
		act((): void => {
			fireEvent.click(picked);
		});

		expect(screen.getByRole("button", { name: "Confirm" }).hasAttribute("disabled")).toBe(true);
	});
});
