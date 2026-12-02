// @vitest-environment jsdom
// The plain table's states at their edges. An add-row button that a new draft row replaces hands focus to the grid.
// Skeleton rows on a resizable layout end in the fill cell, before end-pinned columns or after the rest; a spinner
// row spans the fill too. The empty state spans the fill, does not size itself outside a scroll viewport, widens to an
// overflowing viewport, and still works outside a table. The floating loader falls back to the loading label. The
// pager steps back a page, ignores a press on the current page, and reads "0" for an empty set. A column with no
// header label shows its id, title-cased, in the visibility menu.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ColumnDef } from "@tanstack/react-table";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { TableEngineFeatures, TableEngineTableInstance, TableEngineTableLayout } from "../table-engine";
import { TableEngineColumnVisibility } from "../table-engine-column-visibility";
import { TableEnginePagination } from "../table-engine-pagination";
import { TableEngineTable } from "../table-engine-table";
import { TableEngineTableEmpty, TableEngineTableLoader } from "../table-engine-table-affordances";
import {
	TABLE_ENGINE_TEST_COLUMNS,
	TableEngineResizeObserverStub,
	TableEngineTestHarness,
	type TableEngineTestPerson,
	type TableEngineTestTableOptions,
} from "../testing/table-engine-test-harness";

type Columns = ColumnDef<TableEngineFeatures, TableEngineTestPerson>[];
type Table = TableEngineTableInstance<TableEngineTestPerson>;

const SKELETON_ROWS = 2;
const NARROW_PX = 300;
const WIDE_PX = 900;

beforeEach((): void => {
	vi.stubGlobal("ResizeObserver", TableEngineResizeObserverStub);
});

afterEach((): void => {
	cleanup();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe("the add-row button", () => {
	it("hands focus to the grid when a draft row replaces it", async (): Promise<void> => {
		function Drafting(): React.JSX.Element {
			const [drafting, setDrafting] = React.useState(false);
			const startDraft = React.useCallback((): void => {
				setDrafting(true);
			}, []);
			return (
				<TableEngineTestHarness {...(drafting ? {} : { onRowCreate: startDraft })}>
					<TableEngineTable />
				</TableEngineTestHarness>
			);
		}
		render(<Drafting />);
		const grid = document.querySelector<HTMLTableElement>('table[data-slot="table-engine-table"]');
		if (grid === null) {
			throw new Error("no grid");
		}
		grid.tabIndex = 0;

		await act(async (): Promise<void> => {
			fireEvent.click(screen.getByRole("button", { name: /add row/iu }));
			await new Promise<void>((resolve): void => {
				setTimeout(resolve, 0);
			});
		});

		expect(document.activeElement).toBe(grid);
	});
});

describe("loading rows", () => {
	function renderLoading(layout: TableEngineTableLayout, tableOptions: TableEngineTestTableOptions, mode: "skeleton" | "spinner"): void {
		render(
			<TableEngineTestHarness isLoading loadingMode={mode} skeletonRowCount={SKELETON_ROWS} tableLayout={layout} tableOptions={tableOptions}>
				<TableEngineTable />
			</TableEngineTestHarness>,
		);
	}

	it.each([
		{ label: "after the rest", tableOptions: {} },
		{ label: "before end-pinned columns", tableOptions: { initialState: { columnPinning: { start: [], end: ["role"] } } } },
	])("ends skeleton rows in the fill cell $label", ({ tableOptions }): void => {
		renderLoading({ columnsResizable: true, columnsPinnable: true }, tableOptions, "skeleton");

		expect(document.querySelectorAll('tbody [data-slot="table-engine-table-fill-body-cell"]').length).toBe(SKELETON_ROWS);
	});

	it("spans the fill with a spinner row", (): void => {
		renderLoading({ columnsResizable: true }, {}, "spinner");

		expect(screen.getByRole("status").closest("td")?.getAttribute("colspan")).toBe(String(TABLE_ENGINE_TEST_COLUMNS.length + 1));
	});
});

describe("the empty state and the loader", () => {
	function viewportParent(scrollWidth: number): HTMLDivElement {
		const parent = document.createElement("div");
		Object.defineProperty(parent, "scrollWidth", { configurable: true, value: scrollWidth });
		Object.defineProperty(parent, "clientWidth", { configurable: true, value: NARROW_PX });
		return parent;
	}

	it("spans the fill on a resizable layout, and widens to an overflowing viewport", (): void => {
		const parent = viewportParent(WIDE_PX);
		document.body.append(parent);
		render(
			<TableEngineTestHarness data={[]} tableLayout={{ columnsResizable: true }}>
				<TableEngineTable />
			</TableEngineTestHarness>,
			{ container: parent },
		);

		const message = document.querySelector<HTMLElement>('[data-slot="table-engine-table-empty"]');
		expect(message?.closest("td")?.getAttribute("colspan")).toBe(String(TABLE_ENGINE_TEST_COLUMNS.length + 1));
		expect(message?.style.width).toBe(`${String(NARROW_PX)}px`);
		parent.remove();
	});

	it("does not size itself outside a scroll viewport, and still works outside a table", (): void => {
		vi.spyOn(console, "error").mockImplementation((): void => undefined);
		render(
			<TableEngineTestHarness data={[]}>
				<table>
					<tbody>
						<TableEngineTableEmpty />
					</tbody>
				</table>
			</TableEngineTestHarness>,
		);
		expect(document.querySelector<HTMLElement>('[data-slot="table-engine-table-empty"]')?.style.width).toBe("");
		cleanup();

		// A row outside any table (invalid HTML, but a consumer can render it): the viewport is still measured.
		render(
			<TableEngineTestHarness data={[]}>
				<div>
					<div data-slot="table-engine-table-viewport">
						<TableEngineTableEmpty />
					</div>
				</div>
			</TableEngineTestHarness>,
		);
		expect(document.querySelector('[data-slot="table-engine-table-empty"]')).not.toBeNull();
	});

	it("falls back to the loading label on the floating loader", (): void => {
		render(
			<TableEngineTestHarness>
				<TableEngineTableLoader />
			</TableEngineTestHarness>,
		);

		expect(screen.getByRole("status").textContent).not.toBe("");
	});
});

describe("the pager and the visibility menu", () => {
	function renderPager(data?: readonly TableEngineTestPerson[]): () => Table {
		const tables: Table[] = [];
		render(
			<TableEngineTestHarness tableOptions={{ initialState: { pagination: { pageIndex: 1, pageSize: 2 } } }} {...(data === undefined ? {} : { data })}>
				{(table: Table): React.ReactNode => {
					tables.push(table);
					return <TableEnginePagination />;
				}}
			</TableEngineTestHarness>,
		);
		return (): Table => {
			const table = tables.at(-1);
			if (table === undefined) {
				throw new Error("grid never rendered");
			}
			return table;
		};
	}

	it("steps back a page, and ignores a press on the current page", (): void => {
		const table = renderPager();
		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: "Go to page 2" }));
		});
		expect(table().atoms.pagination.get().pageIndex).toBe(1);

		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: /previous/iu }));
		});
		expect(table().atoms.pagination.get().pageIndex).toBe(0);
	});

	it("reads from zero for an empty set", (): void => {
		renderPager([]);

		expect(document.querySelector('[data-slot="table-engine-pagination"]')?.textContent).toMatch(/\b0\b/u);
	});

	it("title-cases a column shown by its id in the visibility menu", (): void => {
		const columns: Columns = [{ id: "nickname", accessorFn: (person: TableEngineTestPerson): string => person.name }, ...TABLE_ENGINE_TEST_COLUMNS.slice(1)];
		render(
			<TableEngineTestHarness columns={columns}>
				{(table: Table): React.ReactNode => <TableEngineColumnVisibility table={table} trigger={<button type="button">Columns</button>} />}
			</TableEngineTestHarness>,
		);
		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: "Columns" }));
		});

		expect(screen.getByRole("menuitemcheckbox", { name: "nickname" }).className).toContain("capitalize");
	});
});
