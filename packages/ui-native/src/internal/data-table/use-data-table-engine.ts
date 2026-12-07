// The native data table's engine: defaulted props, saved preferences, the settled search, the column definitions and
// the TanStack table itself with its state (plan F-10: split from components/data-table.tsx).
//
// **Design:** one hook per concern (Single Responsibility), composed by `useDataTableEngine` (composition over a god
// function). The engine depends on the `DataTableStorageAdapter` port for preferences, never on a storage backend
// (Dependency Inversion). `resolveDataTableProps` is a pure function, so every default is tested without rendering.

import {
	functionalUpdate,
	useTable,
	type ColumnDef,
	type ColumnFiltersState,
	type PaginationState,
	type ReactTable,
	type RowData,
	type RowSelectionState,
	type SortingState,
	type Updater,
} from "@tanstack/react-table";
import {
	isServerPagination,
	parseDataTablePersistedPrefs,
	reconcileDataTablePrefs,
	type DataTableColumnPinning,
	type DataTableColumnVisibility,
	type DataTablePersistedPrefsPatch,
	type DataTableServerPagination,
} from "@workspace/ui-kit-logic";
import * as React from "react";

import {
	DEFAULT_PAGE_SIZE,
	DEFAULT_PAGE_SIZE_OPTIONS,
	DEFAULT_SKELETON_ROWS,
	NO_ACTIONS,
	NO_FILTERS,
	NO_PINNING,
	NO_SEARCH_KEYS,
	SELECT_FILTER_FN,
	cellValueOf,
	dataTableFeatures,
	scalarText,
	shareExport,
	type DataTableColumn,
	type DataTableFeatures,
	type DataTableProps,
	type DataTableRow,
} from "./data-table-model";

/** The props `resolveDataTableProps` fills a default for. */
type DefaultedProp =
	| "filters"
	| "actions"
	| "searchKeys"
	| "pageSize"
	| "pageSizeOptions"
	| "exporter"
	| "enableColumnVisibility"
	| "enableColumnPinning"
	| "editable"
	| "draggable"
	| "searchDebounceMs"
	| "virtualizeRows"
	| "isLoading"
	| "isRefetching"
	| "skeletonRows"
	| "sortCycle";

/** The table's props with every documented default filled in. */
export type ResolvedDataTableProps = Omit<DataTableProps<RowData>, DefaultedProp> & {
	readonly [Key in DefaultedProp]-?: Exclude<DataTableProps<RowData>[Key], undefined>;
};

/** The TanStack table instance a native data table drives. */
export type DataTableInstance = ReactTable<DataTableFeatures, RowData>;

/**
 * Fills each optional prop's documented default (no filters, actions or search keys, 10 rows a page, the share-sheet
 * exporter, every switch off, no search debounce, five skeleton rows, the `asc-desc` sort cycle).
 *
 * Use it once at the top of the table, so the hooks below read plain values.
 */
export function resolveDataTableProps(props: DataTableProps<RowData>): ResolvedDataTableProps {
	return {
		...props,
		filters: props.filters ?? NO_FILTERS,
		actions: props.actions ?? NO_ACTIONS,
		searchKeys: props.searchKeys ?? NO_SEARCH_KEYS,
		pageSize: props.pageSize ?? DEFAULT_PAGE_SIZE,
		pageSizeOptions: props.pageSizeOptions ?? DEFAULT_PAGE_SIZE_OPTIONS,
		exporter: props.exporter ?? shareExport,
		enableColumnVisibility: props.enableColumnVisibility ?? false,
		enableColumnPinning: props.enableColumnPinning ?? false,
		editable: props.editable ?? false,
		draggable: props.draggable ?? false,
		searchDebounceMs: props.searchDebounceMs ?? 0,
		virtualizeRows: props.virtualizeRows ?? false,
		isLoading: props.isLoading ?? false,
		isRefetching: props.isRefetching ?? false,
		skeletonRows: props.skeletonRows ?? DEFAULT_SKELETON_ROWS,
		sortCycle: props.sortCycle ?? "asc-desc",
	};
}

/** The caller's columns, read four ways: ids in order, definitions and headers by id, and TanStack column defs. */
export interface DataTableColumnModel {
	readonly columnIds: readonly string[];
	readonly definitions: ReadonlyMap<string, DataTableColumn<RowData>>;
	readonly headers: ReadonlyMap<string, string>;
	readonly tableColumns: ColumnDef<DataTableFeatures, RowData>[];
}

/** Reads the caller's columns into the shapes the table needs, once per columns array. */
export function useDataTableColumns(columns: readonly DataTableColumn<RowData>[]): DataTableColumnModel {
	return React.useMemo(
		(): DataTableColumnModel => ({
			columnIds: columns.map((column): string => column.id),
			definitions: new Map(columns.map((column): [string, DataTableColumn<RowData>] => [column.id, column])),
			headers: new Map(columns.map((column): [string, string] => [column.id, column.header])),
			tableColumns: columns.map((column): ColumnDef<DataTableFeatures, RowData> => ({
				id: column.id,
				header: column.header,
				accessorFn: column.value,
				filterFn: SELECT_FILTER_FN,
				enableSorting: column.enableSorting ?? true,
				enableHiding: column.enableHiding ?? true,
				enablePinning: column.enablePinning ?? true,
			})),
		}),
		[columns],
	);
}

/** The search field's text and the filter it has settled into. */
export interface DataTableSearch {
	readonly searchText: string;
	readonly setSearchText: (text: string) => void;
	/** What the rows are filtered by: the text itself, or the text once typing has paused `searchDebounceMs`. */
	readonly globalFilter: string;
	/** Empties the field and the settled filter at once. */
	readonly resetSearch: () => void;
}

/** The search: it settles for `searchDebounceMs` before it filters (at once without a debounce). */
export function useDataTableSearch(searchDebounceMs: number): DataTableSearch {
	const [searchText, setSearchText] = React.useState("");
	const [settledSearch, setSettledSearch] = React.useState("");
	React.useEffect((): (() => void) => {
		if (searchDebounceMs <= 0) {
			return (): void => undefined;
		}
		const timer = setTimeout((): void => {
			setSettledSearch(searchText);
		}, searchDebounceMs);
		return (): void => {
			clearTimeout(timer);
		};
	}, [searchDebounceMs, searchText]);
	const resetSearch = React.useCallback((): void => {
		setSearchText("");
		setSettledSearch("");
	}, []);
	return { searchText, setSearchText, globalFilter: searchDebounceMs <= 0 ? searchText : settledSearch, resetSearch };
}

/** "Every matching row is selected", controlled by the parent when it passes `selectAllPages`. */
export function useSelectAllPages(controlled: boolean | undefined, onChange: ((selectAllPages: boolean) => void) | undefined): readonly [boolean, (next: boolean) => void] {
	const [own, setOwn] = React.useState(false);
	const set = React.useCallback(
		(next: boolean): void => {
			setOwn(next);
			onChange?.(next);
		},
		[onChange],
	);
	return [controlled ?? own, set];
}

interface DataTablePrefs {
	readonly initialPrefs: ReturnType<typeof reconcileDataTablePrefs>;
	/** Writes a change through the storage port, when the table has a `persistKey` and `storage`. */
	readonly persist: (patch: DataTablePersistedPrefsPatch) => void;
}

/** Saved preferences: read once and checked against the live columns; written back one patch at a time. */
function useDataTablePrefs(options: ResolvedDataTableProps, columnIds: readonly string[], isServerMode: boolean): DataTablePrefs {
	const { persistKey, storage, pageSizeOptions, pageSize } = options;
	const [initialPrefs] = React.useState(() => {
		const saved = persistKey === undefined || storage === undefined ? null : storage.read(persistKey);
		const prefs = saved === null ? null : parseDataTablePersistedPrefs(JSON.stringify(saved));
		return reconcileDataTablePrefs({ prefs, columnIds: [...columnIds], pageSizeOptions, defaultPageSize: pageSize, isServerMode });
	});
	const persist = React.useCallback(
		(patch: DataTablePersistedPrefsPatch): void => {
			if (persistKey !== undefined && storage !== undefined) {
				storage.write(persistKey, patch);
			}
		},
		[persistKey, storage],
	);
	return { initialPrefs, persist };
}

/** A state setter that also writes each new value to the saved preferences. */
function usePersistedSetter<TValue>(set: React.Dispatch<React.SetStateAction<TValue>>, save: (next: TValue) => void): (updater: Updater<TValue>) => void {
	return React.useCallback(
		(updater: Updater<TValue>): void => {
			set((current): TValue => {
				const next = functionalUpdate(updater, current);
				save(next);
				return next;
			});
		},
		[save, set],
	);
}

/** Everything the table's controls read and change, beside the TanStack instance. */
export interface DataTableEngine {
	readonly table: DataTableInstance;
	readonly columns: DataTableColumnModel;
	readonly search: DataTableSearch;
	readonly serverPagination: DataTableServerPagination<RowData> | undefined;
	readonly columnFilters: ColumnFiltersState;
	readonly setColumnFilters: React.Dispatch<React.SetStateAction<ColumnFiltersState>>;
	readonly pagination: PaginationState;
	readonly setPagination: React.Dispatch<React.SetStateAction<PaginationState>>;
	readonly columnVisibility: DataTableColumnVisibility;
	readonly columnPinning: DataTableColumnPinning;
	readonly rowSelection: RowSelectionState;
	readonly selectAllPages: boolean;
	readonly setSelectAllPages: (next: boolean) => void;
	readonly persist: (patch: DataTablePersistedPrefsPatch) => void;
}

/** The search's row test: a row matches when any search column's text holds the needle, ignoring case. */
export function matchesSearch(searchColumns: ReadonlySet<string>, row: DataTableRow, needle: string): boolean {
	const lowered = needle.toLowerCase();
	return [...searchColumns].some((key): boolean => scalarText(cellValueOf(row, key)).toLowerCase().includes(lowered));
}

/** The sort's change handler: back to the first page, then the parent sorts (server mode) or the sort is saved. */
function useSortingChange(
	options: ResolvedDataTableProps,
	sorting: SortingState,
	setSorting: (next: SortingState) => void,
	setPagination: React.Dispatch<React.SetStateAction<PaginationState>>,
	persist: (patch: DataTablePersistedPrefsPatch) => void,
): (updater: Updater<SortingState>) => void {
	const { sorting: controlledSorting, onManualSortingChange, pagination: paginationProp } = options;
	const isServerMode = isServerPagination(paginationProp);
	return React.useCallback(
		(updater: Updater<SortingState>): void => {
			const next = functionalUpdate(updater, controlledSorting ?? sorting);
			setSorting(next);
			setPagination((current): PaginationState => ({ ...current, pageIndex: 0 }));
			if (isServerMode) {
				onManualSortingChange?.(next);
			} else {
				persist({ sorting: next });
			}
		},
		[controlledSorting, isServerMode, onManualSortingChange, persist, setPagination, setSorting, sorting],
	);
}

/**
 * The table's engine: its preferences, search, columns and every piece of TanStack state, with the instance built on
 * them. Client mode sorts, filters and pages locally; server mode (`pagination.mode === "server"`) hands each to the
 * parent and shows the page it is given.
 */
export function useDataTableEngine(options: ResolvedDataTableProps, selectable: boolean): DataTableEngine {
	const serverPagination = isServerPagination(options.pagination) ? options.pagination : undefined;
	const columns = useDataTableColumns(options.columns);
	const search = useDataTableSearch(options.searchDebounceMs);
	const { initialPrefs, persist } = useDataTablePrefs(options, columns.columnIds, serverPagination !== undefined);
	const [sorting, setSorting] = React.useState<SortingState>(initialPrefs.sorting);
	const [columnFilters, setColumnFilters] = React.useState<ColumnFiltersState>([]);
	const [pagination, setPagination] = React.useState<PaginationState>({ pageIndex: 0, pageSize: initialPrefs.pageSize });
	const [columnVisibility, setColumnVisibility] = React.useState<DataTableColumnVisibility>(initialPrefs.columnVisibility);
	const [columnPinning, setColumnPinning] = React.useState<DataTableColumnPinning>(options.enableColumnPinning ? initialPrefs.columnPinning : NO_PINNING);
	const [rowSelection, setRowSelection] = React.useState<RowSelectionState>({});
	const [selectAllPages, setSelectAllPages] = useSelectAllPages(options.selectAllPages, options.onSelectAllPagesChange);
	const saveVisibility = React.useCallback(
		(next: DataTableColumnVisibility): void => {
			persist({ columnVisibility: next });
		},
		[persist],
	);
	const savePinning = React.useCallback(
		(next: DataTableColumnPinning): void => {
			persist({ columnPinning: next });
		},
		[persist],
	);
	const handleVisibilityChange = usePersistedSetter(setColumnVisibility, saveVisibility);
	const handlePinningChange = usePersistedSetter(setColumnPinning, savePinning);
	const handleSortingChange = useSortingChange(options, sorting, setSorting, setPagination, persist);
	const searchColumns = React.useMemo((): ReadonlySet<string> => new Set(options.searchKeys), [options.searchKeys]);
	const globalFilterFn = React.useCallback(
		(row: DataTableRow, _columnId: string, filterValue: string): boolean => matchesSearch(searchColumns, row, filterValue),
		[searchColumns],
	);
	const rows = React.useMemo((): RowData[] => [...options.data], [options.data]);
	const getRowIdOption = options.pagination?.getRowId;
	const getRowId = React.useCallback((row: RowData, index: number): string => (getRowIdOption === undefined ? String(index) : getRowIdOption(row)), [getRowIdOption]);
	const table = useTable({
		features: dataTableFeatures,
		data: rows,
		columns: columns.tableColumns,
		getRowId,
		state: {
			sorting: options.sorting ?? sorting,
			columnFilters,
			globalFilter: search.globalFilter,
			pagination: serverPagination === undefined ? pagination : { pageIndex: 0, pageSize: serverPagination.pageSize },
			columnVisibility,
			columnPinning,
			rowSelection,
		},
		onSortingChange: handleSortingChange,
		onColumnFiltersChange: setColumnFilters,
		onPaginationChange: setPagination,
		onColumnVisibilityChange: handleVisibilityChange,
		onColumnPinningChange: handlePinningChange,
		onRowSelectionChange: setRowSelection,
		enableRowSelection: selectable,
		enableColumnPinning: options.enableColumnPinning,
		manualPagination: serverPagination !== undefined,
		manualSorting: serverPagination !== undefined,
		manualFiltering: serverPagination !== undefined,
		...(serverPagination === undefined ? {} : { pageCount: Math.max(1, Math.ceil(serverPagination.totalCount / serverPagination.pageSize)) }),
		globalFilterFn,
	});
	return {
		table,
		columns,
		search,
		serverPagination,
		columnFilters,
		setColumnFilters,
		pagination,
		setPagination,
		columnVisibility,
		columnPinning,
		rowSelection,
		selectAllPages,
		setSelectAllPages,
		persist,
	};
}
