// @vitest-environment jsdom
// The table state at its edges, through the hook. The detail panel steps nowhere past either end or with no panel
// open. A server table ignores a pagination update that moves nothing; an unpaged client table ignores a page change.
// A column resize is kept and saved. A search with no keys matches every row, and a search value that is not text
// matches everything. A selection whose scope is controlled without a value reads as the page. A column filter whose
// value is not a filter is skipped, a filter change takes a paged table back to its first page, and clearing the
// filters cancels a pending search. A server table that turns client-side empties its search box, and preferences
// without their own storage save to the browser's. A tree over a group column puts its toggle in the group's first
// leaf, and leaves an empty group alone.
import { act, cleanup, render, renderHook, screen } from "@testing-library/react";
import type { ColumnDef } from "@tanstack/react-table";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createDataTableQuery, DataTable, type DataTableQueryChange } from "@workspace/ui/components/data-table";
import { UI_KIT_LABELS_EN } from "@workspace/ui/lib/labels/en";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import type { TableEngineFeatures } from "../../table-engine/table-engine";
import type { DataTableColumns, DataTableProps } from "../props";
import { useDataTableState, type DataTableController } from "../use-table-state";

interface Invoice {
	readonly id: string;
	readonly customer: string;
	readonly status: string;
	readonly amount: number;
}

const INVOICES: readonly Invoice[] = [
	{ id: "inv-1", customer: "Cedar", status: "PAID", amount: 30 },
	{ id: "inv-2", customer: "Aspen", status: "VOID", amount: 10 },
	{ id: "inv-3", customer: "Birch", status: "PAID", amount: 20 },
];

const COLUMNS: DataTableColumns<Invoice> = [
	{ accessorKey: "customer", header: "Customer" },
	{ accessorKey: "status", header: "Status" },
	{ accessorKey: "amount", header: "Amount" },
];

const LABELS = UI_KIT_LABELS_EN.dataTable;
const RESIZED_PX = 240;
const SEARCH_DEBOUNCE_MS = 300;

type Props = DataTableProps<Invoice>;

function getRowId(invoice: Invoice): string {
	return invoice.id;
}

function noop(): void {
	return;
}

beforeEach((): void => {
	vi.stubGlobal("matchMedia", (query: string): Pick<MediaQueryList, "matches" | "media" | "addEventListener" | "removeEventListener"> => ({
		matches: query !== "print",
		media: query,
		addEventListener: noop,
		removeEventListener: noop,
	}));
});

afterEach((): void => {
	cleanup();
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
	window.localStorage.clear();
});

function renderState(props: Partial<Props> = {}): { readonly current: () => DataTableController<Invoice>; readonly rerender: (next: Partial<Props>) => void } {
	const base: Props = { data: INVOICES, columns: COLUMNS, getRowId };
	const { result, rerender } = renderHook((overrides: Partial<Props>): DataTableController<Invoice> => useDataTableState({ ...base, ...overrides }, LABELS), {
		initialProps: props,
		wrapper: UiKitTestProviders,
	});
	return {
		current: (): DataTableController<Invoice> => result.current,
		rerender: (next: Partial<Props>): void => {
			rerender(next);
		},
	};
}

describe("the detail panel's steps", () => {
	it("steps nowhere with no panel open, nor past the first row", (): void => {
		const state = renderState({ detail: { mode: "panel", render: (): React.ReactNode => null } });
		act((): void => {
			state.current().onPanelStep(1);
		});
		expect(state.current().panelRowId).toBeNull();

		act((): void => {
			state.current().onPanelRowChange("inv-1");
		});
		act((): void => {
			state.current().onPanelStep(-1);
		});
		expect(state.current().panelRowId).toBe("inv-1");
	});
});

describe("pagination updates", () => {
	it("sends a server table nothing for an update that moves nothing", (): void => {
		const onQueryChange = vi.fn<(query: ReturnType<typeof createDataTableQuery>, change: DataTableQueryChange) => void>();
		const query = createDataTableQuery(2);
		const state = renderState({ source: { mode: "server", totalCount: INVOICES.length, query, onQueryChange } });
		act((): void => {
			state.current().table.setPagination((previous) => ({ ...previous }));
		});

		expect(onQueryChange).not.toHaveBeenCalled();
	});

	it("ignores a page change on an unpaged client table", (): void => {
		const state = renderState();
		act((): void => {
			state.current().table.setPageIndex(1);
		});

		expect(state.current().pageIndex).toBe(0);
	});
});

describe("column sizing, search and filters", () => {
	it("keeps and saves a column resize", (): void => {
		const write = vi.fn();
		const state = renderState({ preferences: { key: "invoices", storage: { read: (): null => null, write } }, columnControls: { resizing: true } });
		act((): void => {
			state.current().table.setColumnSizing({ customer: RESIZED_PX });
		});

		expect(state.current().table.getColumn("customer")?.getSize()).toBe(RESIZED_PX);
		expect(write).toHaveBeenCalledWith("invoices", { columnSizing: { customer: RESIZED_PX } });
	});

	it("matches every row for a search with no keys, and for a search value that is not text", (): void => {
		const noKeys = renderState({ search: { keys: [] } });
		act((): void => {
			noKeys.current().table.setGlobalFilter("zzz");
		});
		expect(noKeys.current().table.getFilteredRowModel().rows).toHaveLength(INVOICES.length);
		cleanup();

		const keyed = renderState({ search: { keys: ["customer"] } });
		act((): void => {
			keyed.current().table.setGlobalFilter(["not", "text"]);
		});
		expect(keyed.current().table.getFilteredRowModel().rows).toHaveLength(INVOICES.length);
	});

	it("skips a column filter whose value is not a filter, and takes a paged table back to its first page on a filter change", (): void => {
		const state = renderState({ paging: { pageSize: 1 } });
		act((): void => {
			state.current().table.setColumnFilters([{ id: "status", value: Number.NaN }]);
		});
		expect(state.current().filterValues).toEqual({});

		act((): void => {
			state.current().onPageChange(1);
		});
		expect(state.current().pageIndex).toBe(1);
		act((): void => {
			state.current().onFilterChange("status", ["PAID"]);
		});
		expect(state.current().pageIndex).toBe(0);
	});

	it("cancels a pending search when the filters are cleared", (): void => {
		vi.useFakeTimers();
		const state = renderState({ search: { keys: ["customer"], debounceMs: SEARCH_DEBOUNCE_MS } });
		act((): void => {
			state.current().search?.onChange("Ced");
		});
		act((): void => {
			state.current().onClearFilters();
		});
		act((): void => {
			vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS);
		});

		expect(state.current().search?.value).toBe("");
		expect(state.current().table.getFilteredRowModel().rows).toHaveLength(INVOICES.length);
	});
});

describe("selection scope, sources and preferences", () => {
	it("reads a controlled scope without a value as the page", (): void => {
		const state = renderState({ selection: { onScopeChange: noop } });

		expect(state.current().scope).toBe("page");
	});

	it("empties the search box when a server table with a search turns client-side", (): void => {
		const query = { ...createDataTableQuery(2), search: "Ced" };
		const state = renderState({ search: { keys: ["customer"] }, source: { mode: "server", totalCount: INVOICES.length, query, onQueryChange: noop } });
		expect(state.current().search?.value).toBe("Ced");

		state.rerender({ search: { keys: ["customer"] } });

		expect(state.current().search?.value).toBe("");
	});

	it("saves preferences without their own storage to the browser's", (): void => {
		const state = renderState({ preferences: { key: "invoices-local" } });
		act((): void => {
			state.current().table.setSorting([{ id: "customer", desc: false }]);
		});

		expect(window.localStorage.length).toBeGreaterThan(0);
	});
});

describe("a tree over grouped columns", () => {
	interface Folder {
		readonly id: string;
		readonly name: string;
		readonly size: number;
		readonly children?: readonly Folder[];
	}

	const FOLDERS: readonly Folder[] = [{ id: "f-1", name: "Docs", size: 3, children: [{ id: "f-2", name: "Notes", size: 1 }] }];

	function readChildren(folder: Folder): Folder[] | undefined {
		return folder.children === undefined ? undefined : [...folder.children];
	}

	function folderId(folder: Folder): string {
		return folder.id;
	}

	it("puts the toggle in the group's first leaf, draws its own cell there, and leaves an empty group alone", (): void => {
		const columns: ColumnDef<TableEngineFeatures, Folder>[] = [
			{
				id: "file",
				header: "File",
				columns: [
					{ accessorKey: "name", header: "Name", cell: (context): string => `name: ${String(context.getValue())}` },
					{ accessorKey: "size", header: "Size" },
				],
			},
		];
		render(<DataTable data={FOLDERS} columns={columns} getRowId={folderId} tree={{ getSubRows: readChildren, defaultExpanded: true, indent: 12 }} />, {
			wrapper: UiKitTestProviders,
		});

		expect(screen.getByText("name: Docs")).toBeDefined();
		expect(screen.getByText("name: Notes")).toBeDefined();
		cleanup();

		const empty: ColumnDef<TableEngineFeatures, Folder>[] = [{ id: "nothing", header: "Nothing", columns: [] }];
		const { result } = renderHook(
			(): DataTableController<Folder> => useDataTableState({ data: FOLDERS, columns: empty, getRowId: folderId, tree: { getSubRows: readChildren } }, LABELS),
			{ wrapper: UiKitTestProviders },
		);
		const [first] = result.current.columns;
		expect(first !== undefined && "columns" in first ? first.columns : null).toEqual([]);
	});
});
