// @vitest-environment jsdom
// The one-choice toolbar filter: without counts (a server table) the options read bare; an option's icon puts a filter
// glyph on "All" too, so the labels line up; choosing "All" clears the filter, and choosing an option sets it.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { UI_KIT_LABELS_EN } from "@workspace/ui/lib/labels/en";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, describe, expect, it, vi } from "vitest";

import { FilterSelect } from "../filter-select";
import type { DataTableFilterChangeHandler, DataTableSelectFilter } from "../props";

const LABELS = UI_KIT_LABELS_EN.dataTable;

const FILTER: DataTableSelectFilter = {
	kind: "select",
	column: "status",
	label: "Status",
	options: [
		{ value: "open", label: "Open", icon: <span>o</span> },
		{ value: "closed", label: "Closed" },
	],
};

afterEach((): void => {
	cleanup();
});

function openList(): void {
	act((): void => {
		fireEvent.click(screen.getByRole("combobox"));
	});
}

function pick(option: HTMLElement): void {
	act((): void => {
		fireEvent.pointerDown(option, { pointerType: "mouse" });
		fireEvent.click(option);
	});
}

describe("FilterSelect", () => {
	it("shows bare labels without counts, and icons on All and the options that have one", (): void => {
		const onFilterChange = vi.fn<DataTableFilterChangeHandler>();
		render(<FilterSelect filter={FILTER} value="open" counts={null} totalCount={9} labels={LABELS} onFilterChange={onFilterChange} />, {
			wrapper: UiKitTestProviders,
		});
		openList();
		expect(screen.getByRole("option", { name: LABELS.filterAll })).toBeTruthy();
		expect(document.querySelectorAll('[data-slot="filter-option-icon"]').length).toBe(2);
		pick(screen.getByRole("option", { name: LABELS.filterAll }));
		expect(onFilterChange).toHaveBeenLastCalledWith("status", null);
	});

	it("sets the chosen option", (): void => {
		const onFilterChange = vi.fn<DataTableFilterChangeHandler>();
		render(<FilterSelect filter={FILTER} value={null} counts={new Map([["closed", 2]])} totalCount={9} labels={LABELS} onFilterChange={onFilterChange} fillWidth />, {
			wrapper: UiKitTestProviders,
		});
		openList();
		pick(screen.getByRole("option", { name: /^Closed/u }));
		expect(onFilterChange).toHaveBeenLastCalledWith("status", "closed");
	});
});
