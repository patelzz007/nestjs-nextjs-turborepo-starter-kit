// @vitest-environment jsdom
// The data table's date-range filter on its own. It can fill its cell. A range open at both ends opens an empty
// calendar; one open only at its start opens on its end's month. Clicking the one picked day again unpicks it, which
// clears the filter. A filter value that is not a range lets every row through.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { UI_KIT_LABELS_EN } from "@workspace/ui/lib/labels/en";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import type * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { TableEngineTableInstance } from "../../table-engine/table-engine";
import { TableEngineTestHarness, type TableEngineTestPerson } from "../../table-engine/testing/table-engine-test-harness";
import { FilterDateRange, localDateRangeFilterFn } from "../filter-date-range";
import type { DataTableDateRangeFilter, DataTableFilterChangeHandler } from "../props";

const FILTER: DataTableDateRangeFilter = { kind: "date-range", column: "shippedAt", label: "Ship date" };
const LABELS = UI_KIT_LABELS_EN.dataTable;

afterEach((): void => {
	cleanup();
});

function openCalendar(): void {
	act((): void => {
		fireEvent.click(screen.getByRole("button", { name: /Ship date/u }));
	});
}

describe("FilterDateRange", () => {
	it("fills its cell, and opens an empty calendar for a range open at both ends", (): void => {
		render(<FilterDateRange filter={FILTER} value={{ from: null, to: null }} labels={LABELS} onFilterChange={vi.fn<DataTableFilterChangeHandler>()} fillWidth />, {
			wrapper: UiKitTestProviders,
		});
		expect(screen.getByRole("button", { name: /Ship date/u }).className).toContain("w-full");
		openCalendar();
		expect(document.querySelector("[data-selected=true]")).toBeNull();
	});

	it("opens a range open at its start on its end's month", (): void => {
		render(<FilterDateRange filter={FILTER} value={{ from: null, to: "2026-11-10" }} labels={LABELS} onFilterChange={vi.fn<DataTableFilterChangeHandler>()} />, {
			wrapper: UiKitTestProviders,
		});
		openCalendar();
		expect(document.querySelector('button[data-day="2026-11-10"]')).not.toBeNull();
	});

	it("clears the filter when the one picked day is clicked again", (): void => {
		const onFilterChange = vi.fn<DataTableFilterChangeHandler>();
		render(<FilterDateRange filter={FILTER} value={{ from: "2026-11-10", to: "2026-11-10" }} labels={LABELS} onFilterChange={onFilterChange} />, {
			wrapper: UiKitTestProviders,
		});
		openCalendar();
		const day = document.querySelector<HTMLButtonElement>('button[data-day="2026-11-10"]');
		if (day === null) {
			throw new Error("no picked day");
		}
		act((): void => {
			fireEvent.click(day);
		});
		expect(onFilterChange).toHaveBeenCalledWith("shippedAt", null);
	});
});

describe("localDateRangeFilterFn", () => {
	it("lets a row through when the filter value is not a range", (): void => {
		const passes = vi.fn<(passed: boolean) => void>();
		render(
			<TableEngineTestHarness>
				{(table: TableEngineTableInstance<TableEngineTestPerson>): React.ReactNode => {
					for (const row of table.getRowModel().rows) {
						passes(localDateRangeFilterFn(row, "age", "not a range"));
					}
					return null;
				}}
			</TableEngineTestHarness>,
		);
		expect(passes).toHaveBeenCalledWith(true);
		expect(passes).not.toHaveBeenCalledWith(false);
	});
});
