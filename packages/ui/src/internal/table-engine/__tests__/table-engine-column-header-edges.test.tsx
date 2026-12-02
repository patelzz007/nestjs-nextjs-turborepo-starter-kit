// @vitest-environment jsdom
// The column header at its edges. Applying a move with no neighbour, or beside one the order lacks, changes nothing;
// a column whose header spans its neighbour moves together with it. A non-sortable column with a resize handle draws
// a button that sorts nothing; its menu offers no sort section but still shows a filter label. Choosing the current
// sort or pin from the menu clears it. A start-pinned resizable column steps its unpin button clear of the handle
// unless nothing follows its group. An unpin whose header is gone before the next frame hands focus to no one.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ColumnDef } from "@tanstack/react-table";
import * as React from "react";
import { afterEach, describe, expect, it } from "vitest";

import type { TableEngineFeatures, TableEngineTableInstance, TableEngineTableLayout } from "../table-engine";
import { applyTableEngineColumnMove, getTableEngineColumnMoveTargets, TableEngineColumnHeader } from "../table-engine-column-header";
import { TABLE_ENGINE_TEST_COLUMNS, TableEngineTestHarness, type TableEngineTestPerson, type TableEngineTestTableOptions } from "../testing/table-engine-test-harness";

type Columns = ColumnDef<TableEngineFeatures, TableEngineTestPerson>[];
type Table = TableEngineTableInstance<TableEngineTestPerson>;

const DEFINITION = ["name", "email", "age", "role"];

afterEach((): void => {
	cleanup();
});

interface Rendered {
	readonly table: () => Table;
	readonly unmount: () => void;
}

interface RenderOptions {
	readonly layout?: TableEngineTableLayout;
	readonly columns?: Columns;
	readonly tableOptions?: TableEngineTestTableOptions;
	readonly filter?: React.ReactNode;
}

/** Headers for the given columns of a live grid. */
function renderHeaders(columnIds: readonly string[], { layout = {}, columns = TABLE_ENGINE_TEST_COLUMNS, tableOptions = {}, filter }: RenderOptions = {}): Rendered {
	const tableRef: { current: Table | null } = { current: null };
	const { unmount } = render(
		<TableEngineTestHarness columns={columns} tableLayout={layout} tableOptions={tableOptions}>
			{(table: Table): React.ReactNode => {
				tableRef.current = table;
				return columnIds.map((columnId: string): React.ReactNode => {
					const column = table.getColumn(columnId);
					return column === undefined ? null : <TableEngineColumnHeader key={columnId} column={column} {...(filter === undefined ? {} : { filter })} />;
				});
			}}
		</TableEngineTestHarness>,
	);
	return {
		unmount,
		table: (): Table => {
			if (tableRef.current === null) {
				throw new Error("grid never rendered");
			}
			return tableRef.current;
		},
	};
}

function openMenu(name: string): void {
	act((): void => {
		fireEvent.click(screen.getByRole("button", { name }));
	});
}

function clickMenuItem(name: string | RegExp): void {
	act((): void => {
		fireEvent.click(screen.getByRole("menuitem", { name }));
	});
}

describe("applying a column move", () => {
	it("changes nothing without a neighbour or beside one the order lacks, and re-seats beside a real one", (): void => {
		const grid = renderHeaders([]);
		const order = { columnOrder: [], definitionOrder: DEFINITION };
		act((): void => {
			applyTableEngineColumnMove(grid.table(), order, ["name"], undefined, "before");
			applyTableEngineColumnMove(grid.table(), order, ["name"], ["ghost"], "after");
		});
		expect(grid.table().atoms.columnOrder.get()).toEqual([]);

		act((): void => {
			applyTableEngineColumnMove(grid.table(), order, ["name"], ["email"], "after");
		});
		expect(grid.table().atoms.columnOrder.get()).toEqual(["email", "name", "age", "role"]);
	});

	it("moves a column together with the neighbour its header spans", (): void => {
		const spanning: Columns = [
			{ accessorKey: "name", header: "Name", meta: { headerColSpan: 2 } },
			...TABLE_ENGINE_TEST_COLUMNS.filter((column: Columns[number]): boolean => column.header !== "Name"),
		];
		const grid = renderHeaders([], { columns: spanning });
		const name = grid.table().getColumn("name");
		if (name === undefined) {
			throw new Error("no name column");
		}

		expect(getTableEngineColumnMoveTargets(name).moving).toEqual(["name", "email"]);
	});
});

describe("headers that cannot sort", () => {
	const UNSORTABLE: Columns = [{ accessorKey: "name", header: "Name", enableSorting: false }, ...TABLE_ENGINE_TEST_COLUMNS.slice(1)];

	it("draws a resizable column's button that sorts nothing", (): void => {
		const grid = renderHeaders(["name"], { layout: { columnsResizable: true }, columns: UNSORTABLE });
		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: "Name" }));
		});

		expect(grid.table().atoms.sorting.get()).toEqual([]);
	});

	it("offers no sort section in its menu, and shows the filter label", (): void => {
		renderHeaders(["name"], { layout: { columnsMovable: true }, columns: UNSORTABLE, filter: "Filtered by name" });
		openMenu("Name");

		expect(screen.getByText("Filtered by name")).toBeDefined();
		expect(screen.queryByRole("menuitem", { name: /Asc/u })).toBeNull();
	});
});

describe("choosing the current setting from the menu", () => {
	it("clears a descending sort, and unpins from either side", (): void => {
		const grid = renderHeaders(["age"], { layout: { columnsPinnable: true } });
		openMenu("Age");
		clickMenuItem(/Desc/u);
		openMenu("Age");
		clickMenuItem(/Desc/u);
		expect(grid.table().atoms.sorting.get()).toEqual([]);

		openMenu("Age");
		clickMenuItem("Pin to left");
		openMenu("Age");
		clickMenuItem("Pin to left");
		expect(grid.table().atoms.columnPinning.get().start).toEqual([]);

		openMenu("Age");
		clickMenuItem("Pin to right");
		openMenu("Age");
		clickMenuItem("Pin to right");
		expect(grid.table().atoms.columnPinning.get().end).toEqual([]);
	});
});

describe("a start-pinned resizable column's unpin button", () => {
	const RESIZABLE_PINNABLE: TableEngineTableLayout = { columnsResizable: true, columnsPinnable: true };

	function unpinWrapperClass(title: string): string {
		return screen.getByRole("button", { name: `Unpin ${title} column` }).parentElement?.className ?? "";
	}

	it("steps clear of the resize handle while columns follow its group", (): void => {
		renderHeaders(["name"], { layout: RESIZABLE_PINNABLE, tableOptions: { initialState: { columnPinning: { start: ["name"], end: [] } } } });

		expect(unpinWrapperClass("Name").split(" ")).toContain("pe-4");
	});

	it("stays put on the group's last column when nothing follows the group", (): void => {
		renderHeaders(["role"], { layout: RESIZABLE_PINNABLE, tableOptions: { initialState: { columnPinning: { start: [...DEFINITION], end: [] } } } });

		expect(unpinWrapperClass("Role").split(" ")).not.toContain("pe-4");
	});
});

describe("unpinning as the header goes away", () => {
	it("hands focus to no one once the header is gone by the next frame", async (): Promise<void> => {
		const grid = renderHeaders(["name"], { layout: { columnsPinnable: true }, tableOptions: { initialState: { columnPinning: { start: ["name"], end: [] } } } });
		const table = grid.table();
		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: "Unpin Name column" }));
			grid.unmount();
		});
		await new Promise<void>((resolve): void => {
			requestAnimationFrame((): void => {
				resolve();
			});
		});

		expect(table.atoms.columnPinning.get().start).toEqual([]);
		expect(document.activeElement).toBe(document.body);
	});
});
