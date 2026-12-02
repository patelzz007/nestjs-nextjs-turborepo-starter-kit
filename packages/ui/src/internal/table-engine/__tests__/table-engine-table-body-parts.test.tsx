// @vitest-environment jsdom
// The body's smaller parts under every layout that styles them. The foot row and its cells take the footer
// background and cell borders, the foot row hands its last real cell the border the fill cell would otherwise end,
// and a skeleton row follows the row border, the stripes and a clickable grid.
import type { ColumnDef } from "@tanstack/react-table";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { TableEngineFeatures, TableEngineTableLayout } from "../table-engine";
import { TableEngineTable } from "../table-engine-table";
import { TableEngineTableBodyRowSkeleton, TableEngineTableFoot, TableEngineTableFootRow, TableEngineTableFootRowCell } from "../table-engine-table-body";
import { TableEngineResizeObserverStub, TableEngineTestHarness, type TableEngineTestPerson } from "../testing/table-engine-test-harness";

beforeEach((): void => {
	vi.stubGlobal("ResizeObserver", TableEngineResizeObserverStub);
});

afterEach((): void => {
	cleanup();
	vi.unstubAllGlobals();
});

const LAYOUTS: readonly TableEngineTableLayout[] = [
	{ footerBackground: true, cellBorder: true, columnsResizable: true, columnsPinnable: true },
	{ footerBackground: false, cellBorder: false, rowBorder: false, stripped: true },
	{ cellBorder: true, columnsResizable: true, columnsPinnable: false },
];

function noop(): void {
	return;
}

function Parts(): React.JSX.Element {
	return (
		<table>
			<tbody>
				<TableEngineTableBodyRowSkeleton data-testid="skeleton">
					<td>Loading</td>
				</TableEngineTableBodyRowSkeleton>
			</tbody>
			<TableEngineTableFoot data-testid="foot">
				<TableEngineTableFootRow data-testid="foot-row">
					<TableEngineTableFootRowCell data-testid="foot-cell">Total</TableEngineTableFootRowCell>
				</TableEngineTableFootRow>
			</TableEngineTableFoot>
		</table>
	);
}

const COLUMNS_WITH_CONTROL: ColumnDef<TableEngineFeatures, TableEngineTestPerson>[] = [
	{ accessorKey: "name", header: "Name", meta: { expandedContent: (person: TableEngineTestPerson): React.ReactNode => `Details for ${person.name}` } },
	{ id: "open", header: "Open", cell: (): React.ReactNode => <button type="button">Open</button> },
];

function rowStatusOf(row: TableEngineTestPerson): "new" | "dirty" | "deleted" | undefined {
	return row.age === 0 ? "new" : undefined;
}

describe("clickable body rows", () => {
	it("activate on Enter or Space on the row, not on another key or from a control inside", (): void => {
		const onRowClick = vi.fn<(row: TableEngineTestPerson) => void>();
		render(
			<TableEngineTestHarness columns={COLUMNS_WITH_CONTROL} onRowClick={onRowClick} tableLayout={{ columnsPinnable: true, stripped: true }} getRowStatus={rowStatusOf}>
				<TableEngineTable />
			</TableEngineTestHarness>,
		);
		const [row] = document.querySelectorAll<HTMLElement>("tbody tr[data-row-id]");
		if (row === undefined) {
			throw new Error("no rows");
		}
		fireEvent.keyDown(row, { key: "Enter" });
		fireEvent.keyDown(row, { key: " " });
		fireEvent.keyDown(row, { key: "a" });
		expect(onRowClick).toHaveBeenCalledTimes(2);

		const [open] = screen.getAllByRole("button", { name: "Open" });
		if (open !== undefined) {
			fireEvent.keyDown(open, { key: "Enter" });
		}
		expect(onRowClick).toHaveBeenCalledTimes(2);
	});

	it("draws an expanded row's detail across the fill column", (): void => {
		render(
			<TableEngineTestHarness columns={COLUMNS_WITH_CONTROL} tableLayout={{ columnsResizable: true }} tableOptions={{ initialState: { expanded: true } }}>
				<TableEngineTable />
			</TableEngineTestHarness>,
		);
		const detail = document.querySelector<HTMLElement>("[data-slot=table-engine-table-expanded-row] td");
		expect(detail?.textContent).toMatch(/^Details for /u);
		expect(Number(detail?.getAttribute("colspan"))).toBeGreaterThan(COLUMNS_WITH_CONTROL.length);
	});
});

describe("table body parts", () => {
	it.each(LAYOUTS)("styles the foot and skeleton rows for layout %#", (tableLayout: TableEngineTableLayout): void => {
		const { getByTestId } = render(
			<TableEngineTestHarness tableLayout={tableLayout} onRowClick={noop}>
				<Parts />
			</TableEngineTestHarness>,
		);
		const footRow = getByTestId("foot-row");
		const footCell = getByTestId("foot-cell");
		const skeleton = getByTestId("skeleton");

		expect(footRow.className.includes("bg-muted/40")).toBe(tableLayout.footerBackground === true);
		expect(footCell.className.includes("border-e")).toBe(tableLayout.cellBorder === true);
		expect(skeleton.className).toContain("cursor-pointer");
		expect(skeleton.className.includes("odd:bg-muted/90")).toBe(tableLayout.stripped === true);
		expect(footRow.querySelector("[data-slot=table-engine-table-fill-foot-cell]") === null).toBe(tableLayout.columnsResizable !== true);
	});
});
