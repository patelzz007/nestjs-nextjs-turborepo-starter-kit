// @vitest-environment jsdom
// The data table's multi-select filter on its own. Past two chosen options the trigger shows a count instead of
// names; it can fill its cell. Open, the search narrows the list (or says nothing matched), rows show their icon and
// row count when known, a row toggles its option, and Clear empties the filter.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { UI_KIT_LABELS_EN } from "@workspace/ui/lib/labels/en";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, describe, expect, it, vi } from "vitest";

import { FilterMultiSelect, searchFilterOptions } from "../filter-multi-select";
import type { DataTableFilterChangeHandler, DataTableMultiSelectFilter } from "../props";

const FILTER: DataTableMultiSelectFilter = {
	kind: "multi-select",
	column: "status",
	label: "Status",
	options: [
		{ value: "open", label: "Open", icon: <span data-testid="open-icon">o</span> },
		{ value: "closed", label: "Closed" },
		{ value: "draft", label: "Draft" },
	],
};

const COUNTS: ReadonlyMap<string, number> = new Map([["open", 4]]);
const LABELS = UI_KIT_LABELS_EN.tableEngine;

afterEach((): void => {
	cleanup();
});

function openList(): void {
	act((): void => {
		fireEvent.click(screen.getByRole("button", { name: /Status/u }));
	});
}

describe("FilterMultiSelect", () => {
	it("counts more than two chosen options on a full-width trigger, and clears them", (): void => {
		const onFilterChange = vi.fn<DataTableFilterChangeHandler>();
		render(<FilterMultiSelect filter={FILTER} value={["open", "closed", "draft"]} counts={null} labels={LABELS} onFilterChange={onFilterChange} fillWidth />, {
			wrapper: UiKitTestProviders,
		});
		const trigger = screen.getByRole("button", { name: /Status/u });
		expect(trigger.className).toContain("w-full");
		expect(trigger.textContent).toContain(LABELS.filterSelectedCount(FILTER.options.length));
		openList();
		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: LABELS.filterClear }));
		});
		expect(onFilterChange).toHaveBeenCalledWith("status", null);
	});

	it("names up to two chosen options, shows icons and known counts, toggles a row, and says when the search matches nothing", (): void => {
		const onFilterChange = vi.fn<DataTableFilterChangeHandler>();
		render(<FilterMultiSelect filter={FILTER} value={["open"]} counts={COUNTS} labels={LABELS} onFilterChange={onFilterChange} />, {
			wrapper: UiKitTestProviders,
		});
		expect(screen.getByRole("button", { name: /Status/u }).textContent).toContain("Open");
		openList();
		expect(screen.getByTestId("open-icon")).toBeTruthy();
		const openRow = screen.getByRole("button", { name: /Open/u, pressed: true });
		expect(openRow.textContent).toContain("4");
		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: /Closed/u, pressed: false }));
		});
		expect(onFilterChange).toHaveBeenCalledWith("status", ["open", "closed"]);
		// Unticking the only chosen option empties the filter.
		act((): void => {
			fireEvent.click(openRow);
		});
		expect(onFilterChange).toHaveBeenLastCalledWith("status", null);

		act((): void => {
			fireEvent.change(screen.getByRole("textbox", { name: "Status" }), { target: { value: "zzz" } });
		});
		expect(screen.getByText(LABELS.filterNoResults)).toBeTruthy();
	});
});

describe("searchFilterOptions", () => {
	it("keeps every option for an empty search and matches labels without case", (): void => {
		expect(searchFilterOptions(FILTER.options, "")).toBe(FILTER.options);
		expect(searchFilterOptions(FILTER.options, "dRa").map((option): string => option.value)).toEqual(["draft"]);
	});
});
