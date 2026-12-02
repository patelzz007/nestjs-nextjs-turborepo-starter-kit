// @vitest-environment jsdom
// The table body at its edges. A modifier press on a control inside a cell starts a range selection; in single mode a
// press on a control focuses its cell, and a cell that cannot be selected takes no focus. A mouse entering a cell
// from a portal does not extend the selection. A skeleton cell of a pinned column carries its pin; a striped virtual
// body stripes by row index; a borderless layout's expanded row has no bottom border; and a subtotal falls back to
// the column's own cell renderer.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { CellContext, ColumnDef } from "@tanstack/react-table";
import type { Rect, Virtualizer } from "@tanstack/react-virtual";
import * as React from "react";
import { createPortal } from "react-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { TableEngineFeatures, TableEngineTableInstance, TableEngineTableLayout } from "../table-engine";
import { TableEngineTable } from "../table-engine-table";
import { TableEngineTableVirtual, type TableEngineTableVirtualizerOptions } from "../table-engine-table-virtual";
import {
	TABLE_ENGINE_TEST_COLUMNS,
	TableEngineResizeObserverStub,
	TableEngineTestHarness,
	type TableEngineTestPerson,
	type TableEngineTestTableOptions,
} from "../testing/table-engine-test-harness";

type Columns = ColumnDef<TableEngineFeatures, TableEngineTestPerson>[];
type Table = TableEngineTableInstance<TableEngineTestPerson>;
type PersonCell = CellContext<TableEngineFeatures, TableEngineTestPerson>;

const ROW_PX = 40;
const VIEWPORT_PX = 200;

beforeEach((): void => {
	vi.stubGlobal("ResizeObserver", TableEngineResizeObserverStub);
});

afterEach((): void => {
	cleanup();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

function NameControl(context: PersonCell): React.JSX.Element {
	return <button type="button">{`open ${String(context.getValue())}`}</button>;
}

function PortalledName(context: PersonCell): React.JSX.Element {
	return createPortal(<span>{`floating ${String(context.getValue())}`}</span>, document.body);
}

const CONTROL_COLUMNS: Columns = [{ accessorKey: "name", header: "Name", size: 160, cell: NameControl }, ...TABLE_ENGINE_TEST_COLUMNS.slice(1)];

/** Renders a grid and hands back the live table. */
function renderGrid(columns: Columns, tableLayout: TableEngineTableLayout, tableOptions: TableEngineTestTableOptions = {}): () => Table {
	const tableRef: { current: Table | null } = { current: null };
	render(
		<TableEngineTestHarness columns={columns} tableLayout={tableLayout} tableOptions={tableOptions}>
			{(table: Table): React.ReactNode => {
				tableRef.current = table;
				return <TableEngineTable />;
			}}
		</TableEngineTestHarness>,
	);
	return (): Table => {
		if (tableRef.current === null) {
			throw new Error("grid never rendered");
		}
		return tableRef.current;
	};
}

describe("pressing inside a cell", () => {
	it("starts a range selection from a modifier press on a control", (): void => {
		const table = renderGrid(CONTROL_COLUMNS, { cellSelection: true });
		act((): void => {
			fireEvent.mouseDown(screen.getByRole("button", { name: "open Alex Johnson" }), { button: 0, ctrlKey: true });
		});
		act((): void => {
			fireEvent.mouseUp(document);
		});

		expect(table().getFocusedCell()?.row.id).toBe("p-1");
	});

	it("focuses the cell from a press on a control in single mode", (): void => {
		const table = renderGrid(CONTROL_COLUMNS, { cellSelection: true, cellSelectionMode: "single" });
		act((): void => {
			fireEvent.mouseDown(screen.getByRole("button", { name: "open Sarah Chen" }), { button: 0 });
		});

		expect(table().getFocusedCell()?.row.id).toBe("p-2");
	});

	it("gives no focus to a cell that cannot be selected in single mode", (): void => {
		const columns: Columns = [{ accessorKey: "name", header: "Name", size: 160, enableCellSelection: false }, ...TABLE_ENGINE_TEST_COLUMNS.slice(1)];
		const table = renderGrid(columns, { cellSelection: true, cellSelectionMode: "single" });
		act((): void => {
			fireEvent.mouseDown(screen.getByText("Alex Johnson"), { button: 0 });
		});

		expect(table().getFocusedCell()).toBeUndefined();
	});

	it("does not extend the selection when the mouse enters from a portal", (): void => {
		const columns: Columns = [{ accessorKey: "name", header: "Name", size: 160, cell: PortalledName }, ...TABLE_ENGINE_TEST_COLUMNS.slice(1)];
		const table = renderGrid(columns, { cellSelection: true });
		act((): void => {
			fireEvent.mouseEnter(screen.getByText("floating Alex Johnson"));
		});

		expect(table().getSelectedCellCount()).toBe(0);
	});
});

describe("how body rows draw", () => {
	it("pins a skeleton cell of a pinned column", (): void => {
		render(
			<TableEngineTestHarness
				isLoading
				loadingMode="skeleton"
				tableLayout={{ columnsPinnable: true }}
				tableOptions={{ initialState: { columnPinning: { start: ["name"], end: [] } } }}>
				<TableEngineTable />
			</TableEngineTestHarness>,
		);

		expect(document.querySelector('tbody td[data-pinned="start"]')).not.toBeNull();
	});

	it("stripes a virtual body by each row's own index", (): void => {
		function observeFixedRect(_instance: Virtualizer<HTMLElement, HTMLTableRowElement>, callback: (rect: Rect) => void): void {
			callback({ width: 800, height: VIEWPORT_PX });
		}
		const options: TableEngineTableVirtualizerOptions = { observeElementRect: observeFixedRect, estimateSize: (): number => ROW_PX };
		render(
			<TableEngineTestHarness tableLayout={{ stripped: true }}>
				<TableEngineTableVirtual height={VIEWPORT_PX} virtualizerOptions={options} />
			</TableEngineTestHarness>,
		);

		const rows = Array.from(document.querySelectorAll<HTMLElement>("tbody tr[data-row-id]"));
		expect(rows.filter((row: HTMLElement): boolean => row.className.includes("bg-muted/90")).length).toBeGreaterThan(0);
		expect(rows.some((row: HTMLElement): boolean => !row.className.split(" ").includes("bg-muted/90"))).toBe(true);
	});

	it("draws an expanded row without a bottom border in a borderless layout", (): void => {
		const columns: Columns = [
			{ accessorKey: "name", header: "Name", size: 160, meta: { expandedContent: (person: TableEngineTestPerson): React.ReactNode => `details of ${person.name}` } },
			...TABLE_ENGINE_TEST_COLUMNS.slice(1),
		];
		renderGrid(columns, { rowBorder: false }, { initialState: { expanded: { "p-1": true } }, getRowCanExpand: (): boolean => true });

		const expanded = document.querySelector<HTMLElement>('[data-slot="table-engine-table-expanded-row"]');
		expect(expanded?.textContent).toBe("details of Alex Johnson");
		expect(expanded?.className).toBe("");
	});

	it("draws a subtotal with the aggregation feature's default renderer", (): void => {
		const columns: Columns = [
			...TABLE_ENGINE_TEST_COLUMNS.filter((column: Columns[number]): boolean => column.header !== "Age"),
			{ accessorKey: "age", header: "Age", size: 80, aggregationFn: "sum" },
		];
		renderGrid(columns, {}, { initialState: { grouping: ["role"] } });

		// Engineers 34 + 45.
		expect(screen.getByText("79")).toBeDefined();
	});
});
