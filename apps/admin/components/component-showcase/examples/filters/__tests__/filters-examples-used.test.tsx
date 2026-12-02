// @vitest-environment jsdom
// Every filters example, used the way a reader builds a query. "Add filter" opens the attribute picker; picking a
// field opens its condition picker ("is", "is any of", "is empty"…); a condition opens the field's value editor.
// Each field is added once per condition, its editor given a value a reader might type (a domain, an amount with
// separators, a word that is no number, a pasted list, a full access code), every choice it offers ticked (a
// multi-select's stacked display, a searched directory's pages) and confirmed every way an editor confirms (Enter,
// Ctrl+Enter, Apply). The examples' own editors and value renderers parse, validate and draw those values; each
// example must keep drawing throughout, and nothing may log a React error.
import { format } from "node:util";

import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import type * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ALL_FEATURE_EXAMPLES, ALL_GUIDELINE_EXAMPLES } from "@/components/component-showcase/generated/examples";
import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

/** What a reader types into an editor: each takes a different path through the editors. */
const VALUES: readonly string[] = ["acme.com", "1,200", "not a number", "alpha\n\n beta \ngamma", "ABC123", "250"];
/** The button that opens the attribute picker. */
const ADD_FILTER = /^add filter$/iu;
/** The buttons that confirm an editor. */
const APPLY = /^apply$/iu;
/** More fields, or conditions of one field, than any example has: each walk stops at the last one. */
const MAX_ITEMS = 12;
/** How many choices one editor ticks: enough to stack a multi-select's display past its glyph limit. */
const MAX_TICKS = 8;
/** How many popups can be open at once (picker, conditions, editor, a nested menu): Escape closes each in turn. */
const MAX_POPUPS = 4;
/** The roles a picker or menu offers its choices as. */
const CHOICE_ROLES: readonly string[] = ["option", "menuitem", "menuitemradio", "menuitemcheckbox", "checkbox", "radio", "switch"];
/** How long a reader waits for a remote search (the examples' fake wire answers well within it). */
const SEARCH_WAIT_MS = 2_000;
/** A heavy example (the inline builder) takes a while under the coverage instrumenter. */
const EXAMPLE_TIMEOUT_MS = 90_000;

/** One argument of a `console.error` call. */
type LoggedPart = string | number | boolean | bigint | symbol | object | null | undefined;

const EXAMPLES: readonly [string, React.ComponentType][] = [
	...(ALL_FEATURE_EXAMPLES.get("filters") ?? []).map((example): [string, React.ComponentType] => [example.label, example.component]),
	...(ALL_GUIDELINE_EXAMPLES.get("filters") ?? []).map((example): [string, React.ComponentType] => [example.file, example.component]),
];

function press(element: HTMLElement): void {
	act((): void => {
		element.focus();
	});
	fireEvent.click(element);
}

async function passTime(ms: number): Promise<void> {
	await act(async (): Promise<void> => {
		await vi.advanceTimersByTimeAsync(ms);
	});
}

/** The newest popup (dialog), or undefined when none is open. */
function newestPopup(): HTMLElement | undefined {
	return screen.queryAllByRole("dialog").at(-1);
}

/** The enabled choices the newest popup offers (none when no popup is open). */
function popupChoices(): HTMLElement[] {
	const popup = newestPopup();
	if (popup === undefined) {
		return [];
	}
	return CHOICE_ROLES.flatMap((role: string): HTMLElement[] => within(popup).queryAllByRole(role)).filter(
		(choice: HTMLElement): boolean => choice.getAttribute("aria-disabled") !== "true" && !choice.hasAttribute("disabled"),
	);
}

/** The fields of the newest popup a reader can type into. */
function popupFields(): (HTMLInputElement | HTMLTextAreaElement)[] {
	const popup = newestPopup();
	if (popup === undefined) {
		return [];
	}
	return [...popup.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input:not([type=checkbox]):not([type=radio]):not([type=hidden]), textarea")].filter(
		(field): boolean => !field.disabled && !field.readOnly,
	);
}

/** Closes every open popup with Escape, newest first, letting each finish closing (its exit runs on the clock). */
async function closePopups(): Promise<void> {
	for (let popups = 0; popups < MAX_POPUPS && newestPopup() !== undefined; popups += 1) {
		fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
		await passTime(SEARCH_WAIT_MS);
	}
}

/**
 * Uses the value editor the newest popup holds: types `value` into its fields, waits for any search that started,
 * ticks up to MAX_TICKS of its choices, then confirms it every way.
 */
async function fillEditor(value: string): Promise<void> {
	for (const field of popupFields()) {
		fireEvent.focus(field);
		fireEvent.change(field, { target: { value } });
	}
	await passTime(SEARCH_WAIT_MS);
	const ticked = popupChoices().slice(0, MAX_TICKS);
	for (const choice of ticked) {
		if (choice.isConnected) {
			press(choice);
		}
	}
	// A multi-pick editor stays open: its first tick is taken back, the way a reader changes their mind.
	const [firstTick] = ticked;
	if (firstTick?.isConnected === true) {
		press(firstTick);
	}
	// A native select picks its last option, then goes back to its first (often "any").
	for (const select of newestPopup()?.querySelectorAll("select") ?? []) {
		const last = select.options.item(select.options.length - 1);
		const first = select.options.item(0);
		fireEvent.change(select, { target: { value: last?.value ?? "" } });
		if (select.isConnected) {
			fireEvent.change(select, { target: { value: first?.value ?? "" } });
		}
	}
	await passTime(SEARCH_WAIT_MS);
	for (const field of popupFields()) {
		fireEvent.keyDown(field, { key: "Enter", ctrlKey: true });
		if (field.isConnected) {
			fireEvent.keyDown(field, { key: "Enter" });
		}
	}
	const apply = screen.queryAllByRole("button", { name: APPLY }).find((button: HTMLElement): boolean => !button.hasAttribute("disabled"));
	if (apply !== undefined) {
		press(apply);
	}
	await passTime(SEARCH_WAIT_MS);
}

/**
 * Adds the field at `fieldSlot` of the attribute picker with its condition at `conditionSlot`, and uses the editor
 * that opens. Returns false once there is no such field or condition.
 */
async function addFieldWithCondition(fieldSlot: number, conditionSlot: number): Promise<boolean> {
	const add = screen.queryAllByRole("button", { name: ADD_FILTER }).at(-1);
	if (add === undefined) {
		return false;
	}
	press(add);
	const field = popupChoices().at(fieldSlot);
	if (field === undefined) {
		await closePopups();
		return false;
	}
	const picker = newestPopup();
	press(field);
	// A field whose picker opens no condition list goes straight to its editor (or adds itself).
	const conditions = newestPopup() === picker ? [] : popupChoices();
	const condition = conditions.at(conditionSlot);
	if (condition === undefined && conditionSlot > 0) {
		await closePopups();
		return false;
	}
	if (condition !== undefined) {
		press(condition);
	}
	await fillEditor(VALUES.at((fieldSlot + conditionSlot) % VALUES.length) ?? "");
	await closePopups();
	return true;
}

/**
 * Opens each chip's value again, so every editor starts from a value it already holds, and backs out of it with
 * Escape from its own field: a reader checking a filter without changing it.
 */
async function reopenChipValues(): Promise<void> {
	for (const segment of document.querySelectorAll<HTMLElement>("[data-segment=value]")) {
		if (!segment.isConnected) {
			continue;
		}
		press(segment);
		await passTime(SEARCH_WAIT_MS);
		const [field] = popupFields();
		if (field !== undefined) {
			fireEvent.keyDown(field, { key: "Escape" });
			await passTime(SEARCH_WAIT_MS);
		}
		await closePopups();
	}
}

describe("every filters example, used", () => {
	installJsdomUiShims();
	let logged: string[] = [];

	beforeEach((): void => {
		logged = [];
		vi.spyOn(console, "error").mockImplementation((...parts: readonly LoggedPart[]): void => {
			logged.push(format(...parts));
		});
		// The examples' remote searches answer after a (fake) network latency.
		vi.useFakeTimers();
	});

	afterEach((): void => {
		cleanup();
		vi.useRealTimers();
		vi.restoreAllMocks();
	});

	it("has examples to use", () => {
		expect(EXAMPLES.length).toBeGreaterThan(0);
	});

	it.each(EXAMPLES)(
		"%s builds a query from every field, condition and value",
		async (_name: string, Example: React.ComponentType): Promise<void> => {
			const { container } = render(<Example />, { wrapper: UiKitTestProviders });

			for (let fieldSlot = 0; fieldSlot < MAX_ITEMS; fieldSlot += 1) {
				let conditionSlot = 0;
				while (conditionSlot < MAX_ITEMS && (await addFieldWithCondition(fieldSlot, conditionSlot))) {
					conditionSlot += 1;
				}
				if (conditionSlot === 0) {
					break;
				}
			}
			await reopenChipValues();

			expect(container.childElementCount).toBeGreaterThan(0);
			expect(logged).toEqual([]);
		},
		EXAMPLE_TIMEOUT_MS,
	);
});
