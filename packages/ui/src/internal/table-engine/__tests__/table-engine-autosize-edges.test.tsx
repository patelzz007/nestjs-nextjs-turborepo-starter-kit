// @vitest-environment jsdom
// The engine's coordinator and spans at their edges. An auto-size growth whose column is hidden, or that the user
// resized, has nothing to preview, and a streaming reflow over a user's width commits nothing. A consumer minSize
// floors the reflow. Adopting a width for another column changes nothing; a reset re-arms the column. When the armed
// column is hidden another auto-size column takes over and the first gets its width back, unless the user resized it.
// A span stops at a covered leaf rendered elsewhere. A page change clears a cell selection.
import { act, cleanup, render } from "@testing-library/react";
import { useTable, type ColumnDef } from "@tanstack/react-table";
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createTableEngineAutoSizeController, getTableEngineHeaderSpans, tableEngineFeatures, type TableEngineFeatures, type TableEngineTableInstance } from "../table-engine";
import { TableEngineTable } from "../table-engine-table";
import { TABLE_ENGINE_TEST_COLUMNS, TABLE_ENGINE_TEST_PEOPLE, TableEngineTestHarness, type TableEngineTestPerson } from "../testing/table-engine-test-harness";

type Columns = ColumnDef<TableEngineFeatures, TableEngineTestPerson>[];
type Table = TableEngineTableInstance<TableEngineTestPerson>;

const BASE_PX = 100;
const FREE_PX = 50;
const USER_PX = 180;
const MIN_PX = 130;
/** Past the coordinator's settle window, so the next measurement commits at once. */
const PAST_SETTLE_MS = 1000;

afterEach((): void => {
	cleanup();
	vi.useRealTimers();
});

function renderTable(columns: Columns): Table {
	const tables: Table[] = [];
	function Inspector(): null {
		tables.push(useTable({ features: tableEngineFeatures, columns, data: [...TABLE_ENGINE_TEST_PEOPLE] }));
		return null;
	}
	render(<Inspector />);
	const table = tables.at(-1);
	if (table === undefined) {
		throw new Error("table not created");
	}
	return table;
}

const ONE_AUTO: Columns = [
	{ accessorKey: "name", header: "Name", size: BASE_PX, meta: { autoSize: true } },
	{ accessorKey: "email", header: "Email", size: BASE_PX },
];

const TWO_AUTO: Columns = [
	{ accessorKey: "name", header: "Name", size: BASE_PX, meta: { autoSize: true } },
	{ accessorKey: "email", header: "Email", size: BASE_PX, meta: { autoSize: true } },
];

function grow(table: Table, free: number): ReturnType<typeof createTableEngineAutoSizeController> {
	const controller = createTableEngineAutoSizeController(table);
	act((): void => {
		controller.apply(free);
	});
	return controller;
}

describe("auto-size previews and reflows", () => {
	it("previews nothing once the grown column is hidden, or once the user resized it", (): void => {
		const hidden = renderTable(ONE_AUTO);
		const controller = grow(hidden, FREE_PX);
		act((): void => {
			hidden.setColumnVisibility({ name: false });
		});
		expect(controller.preview(0)).toBeNull();
		cleanup();

		const resized = renderTable(ONE_AUTO);
		const other = grow(resized, FREE_PX);
		act((): void => {
			resized.setColumnSizing((old) => ({ ...old, name: USER_PX }));
		});
		expect(other.preview(0)).toBeNull();
	});

	it("commits no streaming reflow over a width the user took", (): void => {
		vi.useFakeTimers();
		const table = renderTable(ONE_AUTO);
		const controller = grow(table, FREE_PX);
		act((): void => {
			table.setColumnSizing((old) => ({ ...old, name: USER_PX }));
		});
		vi.advanceTimersByTime(PAST_SETTLE_MS);

		expect(controller.apply(FREE_PX)).toBe(false);
		expect(table.atoms.columnSizing.get().name).toBe(USER_PX);
	});

	it("floors a reflow at a consumer minSize", (): void => {
		const floored: Columns = [{ accessorKey: "name", header: "Name", size: BASE_PX, minSize: MIN_PX, meta: { autoSize: true } }, ...ONE_AUTO.slice(1)];
		const table = renderTable(floored);
		const controller = grow(table, FREE_PX);

		expect(controller.preview(-FREE_PX * 2)?.size).toBe(MIN_PX);
	});
});

describe("adopting, resetting and handing over", () => {
	it("ignores a width adopted for another column, and re-arms after a reset", (): void => {
		const table = renderTable(ONE_AUTO);
		const controller = grow(table, FREE_PX);
		controller.adopt("email", USER_PX);
		expect(controller.preview(0)?.current).toBe(BASE_PX + FREE_PX);

		act((): void => {
			table.resetColumnSizing(true);
		});
		act((): void => {
			expect(controller.apply(FREE_PX)).toBe(true);
		});
		expect(table.atoms.columnSizing.get().name).toBe(BASE_PX + FREE_PX);
	});

	it("gives a hidden column its width back when another takes over, unless the user resized it", (): void => {
		const table = renderTable(TWO_AUTO);
		const controller = grow(table, FREE_PX);
		act((): void => {
			table.setColumnVisibility({ name: false });
		});
		act((): void => {
			controller.apply(FREE_PX);
		});
		expect(table.atoms.columnSizing.get()).toEqual({ name: BASE_PX, email: BASE_PX + FREE_PX });
		cleanup();

		const resized = renderTable(TWO_AUTO);
		const second = grow(resized, FREE_PX);
		act((): void => {
			resized.setColumnSizing((old) => ({ ...old, name: USER_PX }));
			resized.setColumnVisibility({ name: false });
		});
		act((): void => {
			second.apply(FREE_PX);
		});
		expect(resized.atoms.columnSizing.get()).toEqual({ name: USER_PX, email: BASE_PX + FREE_PX });
	});
});

describe("header spans and pages", () => {
	it("stops a span at a covered leaf that renders elsewhere", (): void => {
		const spanning: Columns = [
			{ accessorKey: "name", header: "Name", meta: { headerColSpan: 2 } },
			...TABLE_ENGINE_TEST_COLUMNS.filter((column: Columns[number]): boolean => column.header !== "Name"),
		];
		const tables: Table[] = [];
		render(
			<TableEngineTestHarness columns={spanning} tableOptions={{ initialState: { columnOrder: ["name", "age", "email", "role"] } }}>
				{(table: Table): React.ReactNode => {
					tables.push(table);
					return null;
				}}
			</TableEngineTestHarness>,
		);
		const table = tables.at(-1);
		if (table === undefined) {
			throw new Error("grid never rendered");
		}

		expect(getTableEngineHeaderSpans(table).has("name")).toBe(false);
	});

	it("clears a cell selection on a page change", (): void => {
		const tables: Table[] = [];
		render(
			<TableEngineTestHarness tableLayout={{ cellSelection: true }} tableOptions={{ initialState: { pagination: { pageIndex: 0, pageSize: 2 } } }}>
				{(table: Table): React.ReactNode => {
					tables.push(table);
					return <TableEngineTable />;
				}}
			</TableEngineTestHarness>,
		);
		const live = (): Table => {
			const table = tables.at(-1);
			if (table === undefined) {
				throw new Error("grid never rendered");
			}
			return table;
		};
		act((): void => {
			live().setFocusedCell("p-1", "name");
		});
		expect(live().getFocusedCell()).toBeDefined();

		act((): void => {
			live().setPageIndex(1);
		});

		expect(live().getFocusedCell()).toBeUndefined();
	});
});
