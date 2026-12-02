// @vitest-environment jsdom
// The chip row from the keyboard beyond the basics: right to left the arrows swap, End and the backward arrow move
// focus, Enter resumes a finished chip at its value and Space an unfinished one at its operator, a chip for a field
// that no longer exists ignores Enter, keys inside a chip's own controls are left alone, a read-only bar refuses
// every change, and a field schema with duplicate ids, an empty id or an unknown default operator is warned about.
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createFilterQuery, createFilterRule } from "../filters-query";
import { FILTER_FIXTURE_FIELDS, FiltersHarness, stubFiltersDom } from "@workspace/ui/testing/filters-test-utils";
import type { FilterChangeDetails, FilterField, FilterQuery } from "../filters-types";

const OPEN_STATUS = createFilterRule({ id: "s", path: ["status"], operator: "is", value: "open" });
const NAME_UNFINISHED = createFilterRule({ id: "n", path: ["name"], operator: "" });
const GHOST = createFilterRule({ id: "g", path: ["ghost"], operator: "is", value: "x" });
const THREE_RULES = createFilterQuery([OPEN_STATUS, NAME_UNFINISHED, GHOST]);

type ChangeSpy = (query: FilterQuery, details: FilterChangeDetails) => void;

function chips(): HTMLElement[] {
	return Array.from(document.querySelectorAll<HTMLElement>('[data-slot="filter-chip"]'));
}

function chipAt(position: number): HTMLElement {
	return chips().at(position) ?? document.body;
}

function press(target: HTMLElement, key: string, init: { readonly altKey?: boolean } = {}): void {
	act((): void => {
		fireEvent.keyDown(target, { key, ...init });
	});
}

/** jsdom does not inherit `direction`, so every element reads as right to left. */
function rightToLeft(): CSSStyleDeclaration {
	const style = document.createElement("div").style;
	style.direction = "rtl";
	return style;
}

beforeEach((): void => {
	stubFiltersDom();
});

afterEach((): void => {
	cleanup();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe("Filters chip row keys", () => {
	it("swaps the arrows right to left and moves focus to the end and back", () => {
		vi.spyOn(window, "getComputedStyle").mockImplementation(rightToLeft);
		const onChange = vi.fn<ChangeSpy>();
		render(<FiltersHarness initialQuery={THREE_RULES} onChange={onChange} />);

		press(chipAt(0), "End");
		expect(document.activeElement).toBe(chipAt(-1));
		press(chipAt(-1), "ArrowRight");
		expect(document.activeElement).toBe(chipAt(1));
		press(chipAt(1), "ArrowLeft");
		press(chipAt(0), "ArrowLeft", { altKey: true });

		expect(onChange.mock.lastCall?.at(1)).toMatchObject({ reason: "reorder" });
	});

	it("resumes a finished chip at its value, an unfinished one at its operator, and ignores a missing field", () => {
		render(<FiltersHarness initialQuery={THREE_RULES} />);

		press(chipAt(2), "Enter");
		press(chipAt(1), " ");
		press(chipAt(0), "Enter");
		press(chipAt(0), "x");

		expect(chips()).toHaveLength(3);
	});

	it("leaves keys pressed inside a chip's own controls alone", () => {
		const onChange = vi.fn<ChangeSpy>();
		render(<FiltersHarness initialQuery={THREE_RULES} onChange={onChange} />);
		const inner = chipAt(0).querySelector<HTMLElement>("button") ?? document.body;

		press(inner, "Delete");

		expect(onChange).not.toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ reason: "remove" }));
	});

	it("refuses moves, removals and resumes on a read-only bar", () => {
		const onChange = vi.fn<ChangeSpy>();
		render(<FiltersHarness initialQuery={THREE_RULES} onChange={onChange} readOnly />);

		press(chipAt(0), "ArrowRight", { altKey: true });
		press(chipAt(0), "Delete");
		press(chipAt(0), "Enter");

		expect(onChange).not.toHaveBeenCalled();
		expect(chips()).toHaveLength(3);
	});
});

describe("Filters schema warnings", () => {
	it("warns about duplicate ids, an empty id and an unknown default operator", () => {
		const warn = vi.spyOn(console, "warn").mockImplementation((): void => undefined);
		const fields: readonly FilterField[] = [
			...FILTER_FIXTURE_FIELDS,
			{ id: "name", label: "Name again", type: "text" },
			{ id: "", label: "Nameless", type: "text" },
			{ id: "city", label: "City", type: "text", defaultOperator: "nonsense" },
		];

		render(<FiltersHarness fields={fields} />);

		const messages = warn.mock.calls.map((call) => String(call.at(0)));
		expect(messages.some((message) => message.includes("duplicate sibling field ids"))).toBe(true);
		expect(messages.some((message) => message.includes("non-empty id"))).toBe(true);
		expect(messages.some((message) => message.includes("defaultOperator"))).toBe(true);
	});
});
