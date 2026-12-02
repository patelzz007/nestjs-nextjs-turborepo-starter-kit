// @vitest-environment jsdom
// The data table examples' handlers that a reader reaches by dragging, scrolling or editing — gestures jsdom cannot
// make. The real DataTable and Spreadsheet still draw every example; beside them sit buttons that call the handler
// each example passed in (load more, reorder, edit a cell, a row action, a bulk action, the empty state's action and
// an error's retry), and the table shows what the handler did.
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { RowData } from "@tanstack/react-table";
import { DataTable, type DataTableBulkAction, type DataTableProps, type DataTableRowAction } from "@workspace/ui/components/data-table";
import type { SpreadsheetProps } from "@workspace/ui/components/spreadsheet";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DataTable7Example } from "@/components/component-showcase/examples/data-table/data-table-7";
import { DataTable15Example } from "@/components/component-showcase/examples/data-table/data-table-15";
import { getStoreId, STORE_SALES_COLUMNS, STORES } from "@/components/component-showcase/examples/data-table/data-table-17";
import { DataTable19Example } from "@/components/component-showcase/examples/data-table/data-table-19";
import { DataTable20Example } from "@/components/component-showcase/examples/data-table/data-table-20";
import { DataTable26Example } from "@/components/component-showcase/examples/data-table/data-table-26";
import { DataTableRecipeCohortRetention } from "@/components/component-showcase/examples/data-table/data-table-recipe-cohort-retention";
import { DataTableRecipeInventoryAllocation } from "@/components/component-showcase/examples/data-table/data-table-recipe-inventory-allocation";
import { DataTableRecipeLogs } from "@/components/component-showcase/examples/data-table/data-table-recipe-logs";
import { DataTableRecipeScheduleMatrix } from "@/components/component-showcase/examples/data-table/data-table-recipe-schedule-matrix";
import { DataTableRecipeTreeVariants } from "@/components/component-showcase/examples/data-table/data-table-recipe-tree-variants";
import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

/** The cell the next "Edit the first row" or "Write the first row" writes, and what it writes. */
const nextEdit = vi.hoisted((): { columnId: string; value: string | number } => ({ columnId: "", value: "" }));

/** Wider than the card breakpoint, so the tables draw their rows. */
const DESKTOP_TABLE_WIDTH_PX = 1200;
const TABLE_HEIGHT_PX = 600;

function RowActionTrigger<TData>({ action, row }: { readonly action: DataTableRowAction<TData>; readonly row: TData }): React.JSX.Element {
	const { onSelect } = action;
	const run = React.useCallback((): void => {
		void onSelect(row);
	}, [onSelect, row]);
	return (
		<button type="button" onClick={run}>
			{action.label}
		</button>
	);
}

function BulkActionTrigger<TData>({ action, rows }: { readonly action: DataTableBulkAction<TData>; readonly rows: readonly TData[] }): React.JSX.Element {
	const { onSelect } = action;
	const run = React.useCallback((): void => {
		void onSelect([...rows], { scope: "page", totalMatchingRows: rows.length });
	}, [onSelect, rows]);
	return (
		<button type="button" onClick={run}>
			{`${action.label} on every row`}
		</button>
	);
}

/** A button per handler the example passed its table, beside the real table. */
function HandlerPanel<TData extends RowData>({ props }: { readonly props: DataTableProps<TData> }): React.JSX.Element {
	const { data, getRowId, source, rowReorder, editing, rowActions, selection, emptyState, status, detail } = props;
	const [firstRow] = data;
	const loadMore = React.useCallback((): void => {
		if (source?.mode === "infinite") {
			source.onLoadMore();
		}
	}, [source]);
	const reverse = React.useCallback((): void => {
		const ids = data.map((row) => getRowId(row));
		rowReorder?.onReorder({ activeId: ids.at(0) ?? "", overId: ids.at(-1) ?? "", parentId: null, orderedIds: [...ids].reverse() });
	}, [data, getRowId, rowReorder]);
	const edit = React.useCallback((): void => {
		if (firstRow !== undefined && editing !== undefined) {
			// The examples' edit handlers settle synchronously; the test reads what they did, not the returned promise.
			void editing.onCellEdit({ rowId: getRowId(firstRow), columnId: nextEdit.columnId, value: nextEdit.value, previousValue: null, row: firstRow, source: "edit" });
		}
	}, [editing, firstRow, getRowId]);
	return (
		<div aria-label="Handlers" role="group">
			<button type="button" onClick={loadMore}>
				Load more
			</button>
			<button type="button" onClick={reverse}>
				Reverse the rows
			</button>
			<button type="button" onClick={edit}>
				Edit the first row
			</button>
			{firstRow === undefined ? null : (rowActions ?? []).map((action) => <RowActionTrigger key={action.key} action={action} row={firstRow} />)}
			{(selection?.bulkActions ?? []).map((action) => (
				<BulkActionTrigger key={action.key} action={action} rows={data} />
			))}
			{emptyState?.action === undefined ? null : (
				<button type="button" onClick={emptyState.action.onClick}>
					{`Empty: ${emptyState.action.label}`}
				</button>
			)}
			{status?.onRetry === undefined ? null : (
				<button type="button" onClick={status.onRetry}>
					Error: retry
				</button>
			)}
			{firstRow === undefined || detail === undefined ? null : <section aria-label="First row detail">{detail.render(firstRow)}</section>}
		</div>
	);
}

vi.mock("@workspace/ui/components/data-table", async (importOriginal) => {
	const actual = await importOriginal<typeof import("@workspace/ui/components/data-table")>();
	function DataTableWithHandlers<TData extends RowData>(props: DataTableProps<TData>): React.JSX.Element {
		return (
			<>
				<actual.DataTable {...props} />
				<HandlerPanel props={props} />
			</>
		);
	}
	return { ...actual, DataTable: DataTableWithHandlers };
});

vi.mock("@workspace/ui/components/spreadsheet", async (importOriginal) => {
	const actual = await importOriginal<typeof import("@workspace/ui/components/spreadsheet")>();
	function SpreadsheetWithWrite<TData extends RowData>(props: SpreadsheetProps<TData>): React.JSX.Element {
		const { data, getRowId, onCellsChange } = props;
		const write = React.useCallback((): void => {
			const [firstRow] = data;
			if (firstRow !== undefined) {
				onCellsChange?.({
					source: "edit",
					rejected: [],
					changes: [{ rowId: getRowId(firstRow), columnId: nextEdit.columnId, row: firstRow, previousValue: null, value: nextEdit.value }],
				});
			}
		}, [data, getRowId, onCellsChange]);
		return (
			<>
				<actual.Spreadsheet {...props} />
				<button type="button" onClick={write}>
					Write the first row
				</button>
			</>
		);
	}
	return { ...actual, Spreadsheet: SpreadsheetWithWrite };
});

function press(name: string): void {
	act((): void => {
		fireEvent.click(within(screen.getAllByRole("group", { name: "Handlers" }).at(-1) ?? document.body).getByRole("button", { name }));
	});
}

/** The text of every body cell of one column, top to bottom. */
function columnTexts(columnId: string): readonly string[] {
	return Array.from(document.querySelectorAll(`td[data-col-id="${columnId}"]`), (cell) => cell.textContent);
}

beforeEach((): void => {
	vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function tableBox(this: Element): DOMRect {
		return this.getAttribute("data-slot") === "data-table" ? new DOMRect(0, 0, DESKTOP_TABLE_WIDTH_PX, TABLE_HEIGHT_PX) : new DOMRect();
	});
});

afterEach((): void => {
	cleanup();
	vi.useRealTimers();
	vi.restoreAllMocks();
});

describe("data table example handlers", () => {
	installJsdomUiShims();

	it("19 shows the next batch when the table asks for more", () => {
		render(<DataTable19Example />, { wrapper: UiKitTestProviders });
		const before = screen.getByText(/^Showing \d+ of \d+$/u).textContent;

		press("Load more");

		expect(screen.getByText(/^Showing \d+ of \d+$/u).textContent).not.toBe(before);
	});

	it("20 asks the pretend server once for the next batch, shows it when it answers, and drops a request still out when it leaves", () => {
		vi.useFakeTimers();
		const { unmount } = render(<DataTable20Example />, { wrapper: UiKitTestProviders });
		const before = screen.getByText(/^Loaded \d+ of \d+$/u).textContent;

		press("Load more");
		press("Load more");
		act((): void => {
			vi.runOnlyPendingTimers();
		});
		expect(screen.getByText(/^Loaded \d+ of \d+$/u).textContent).not.toBe(before);

		press("Load more");
		unmount();
		expect(vi.getTimerCount()).toBe(0);
	});

	it("7 keeps the order a drag leaves", () => {
		render(<DataTable7Example />, { wrapper: UiKitTestProviders });
		const before = columnTexts("title");

		press("Reverse the rows");

		expect(columnTexts("title")).toEqual([...before].reverse());
	});

	it("26 tracks a cell edit and a delete mark as unsaved changes, and a second delete press restores the row", () => {
		nextEdit.columnId = "title";
		nextEdit.value = "Rewritten section";
		render(<DataTable26Example />, { wrapper: UiKitTestProviders });

		press("Edit the first row");
		expect(screen.getByText("1 unsaved change")).toBeTruthy();
		press("Delete or restore");
		expect(document.querySelector('tr[data-row-status="deleted"]')).not.toBeNull();
		press("Delete or restore");
		expect(screen.getByText("Everything is saved.")).toBeTruthy();
	});

	it("15 leaves its empty and error states for the ready rows", () => {
		render(<DataTable15Example />, { wrapper: UiKitTestProviders });

		fireEvent.click(screen.getByRole("button", { name: /^Empty$/u }));
		press("Empty: Add section");
		expect(screen.queryByText("No sections yet")).toBeNull();

		fireEvent.click(screen.getByRole("button", { name: /^Error$/u }));
		press("Error: retry");
		expect(screen.queryByText("The sections could not be loaded.")).toBeNull();
	});

	it("inventory allocation keeps an edited figure", () => {
		nextEdit.columnId = "allocated";
		nextEdit.value = 80;
		render(<DataTableRecipeInventoryAllocation />, { wrapper: UiKitTestProviders });

		press("Edit the first row");

		expect(columnTexts("allocated").at(0)).toBe("80");
	});

	it("logs draws a line's detail panel: its time, message, request and duration", () => {
		render(<DataTableRecipeLogs />, { wrapper: UiKitTestProviders });

		const panel = within(screen.getByRole("region", { name: "First row detail" }));
		expect(panel.getByText("Request")).toBeTruthy();
		expect(panel.getByText(/ ms$/u)).toBeTruthy();
	});

	it("tree variants offers its demo bulk action on the selectable tree", () => {
		render(<DataTableRecipeTreeVariants />, { wrapper: UiKitTestProviders });
		fireEvent.click(screen.getByRole("button", { name: "Selectable" }));

		press("Message on every row");

		expect(screen.getByRole("button", { name: "Selectable" }).getAttribute("aria-pressed")).toBe("true");
	});

	it("schedule writes a shift typed into the grid", () => {
		nextEdit.columnId = "Mon";
		nextEdit.value = "N";
		render(<DataTableRecipeScheduleMatrix />, { wrapper: UiKitTestProviders });
		const monday = (): string => screen.getByText("Mon", { selector: "dt" }).nextElementSibling?.textContent ?? "";
		const before = monday();

		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: "Write the first row" }));
		});

		expect(monday()).not.toBe(before);
	});

	it("17's week columns draw each week's sales as a number", () => {
		render(<DataTable data={STORES} columns={STORE_SALES_COLUMNS} getRowId={getStoreId} />, { wrapper: UiKitTestProviders });

		// Store 1's first week: the base figure, with a thousands separator.
		expect(screen.getAllByText("1,200").length).toBeGreaterThan(0);
	});

	it("cohort retention draws each month's share from its column's value", () => {
		render(<DataTableRecipeCohortRetention />, { wrapper: UiKitTestProviders });

		expect(screen.getAllByText(/^\d+%$/u).length).toBeGreaterThan(0);
	});
});
