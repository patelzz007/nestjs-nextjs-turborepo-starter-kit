// DataTable preferences and cell values, shared by the web and native kits: what a table remembers (hidden and
// pinned columns, page size, sort), checked at the storage boundary, and the cell values it reads for search and
// export. The state shapes match TanStack Table's structurally.

import { LIST_SLOT_INDEX } from "@workspace/shared";
import { z } from "zod";

/** Which columns are shown, by id (TanStack's `DataTableColumnVisibility`). */
export type DataTableColumnVisibility = Record<string, boolean>;

/** One column's sort (TanStack's `ColumnSort`). */
export interface DataTableColumnSort {
	desc: boolean;
	id: string;
}

/** The sort, most significant column first (TanStack's `DataTableSorting`). */
export type DataTableSorting = DataTableColumnSort[];

/** Columns pinned to the start and to the end (TanStack's `DataTableColumnPinning`). */
export interface DataTableColumnPinning {
	start: string[];
	end: string[];
}

const sortingStateEntrySchema = z.object({
	id: z.string(),
	desc: z.boolean(),
});

const columnPinningStateSchema = z.object({
	start: z.array(z.string()).optional(),
	end: z.array(z.string()).optional(),
});

/** How much room each row takes. */
export const DataTableDensitySchema = z.enum(["compact", "comfortable", "spacious"]);

export type DataTableDensity = z.output<typeof DataTableDensitySchema>;

/** The density a table starts with. */
export const DEFAULT_DATA_TABLE_DENSITY: DataTableDensity = "comfortable";

/** Column widths in pixels, by column id (TanStack's `ColumnSizingState`). */
export type DataTableColumnSizing = Record<string, number>;

/** Persisted DataTable preferences validated at the localStorage boundary. */
export const DataTablePersistedPrefsSchema = z.object({
	columnVisibility: z.record(z.string(), z.boolean()).optional(),
	pageSize: z.number().int().positive().optional(),
	sorting: z.array(sortingStateEntrySchema).optional(),
	columnPinning: columnPinningStateSchema.optional(),
	columnOrder: z.array(z.string()).optional(),
	columnSizing: z.record(z.string(), z.number().positive()).optional(),
	density: DataTableDensitySchema.optional(),
});

export type DataTablePersistedPrefs = z.output<typeof DataTablePersistedPrefsSchema>;

const dataTablePrefsPatchSchema = DataTablePersistedPrefsSchema.partial();

export type DataTablePersistedPrefsPatch = z.output<typeof dataTablePrefsPatchSchema>;

/** Scalar cell values safe for export stringification. */
export const DataTableCellScalarSchema = z.union([z.string(), z.number(), z.boolean(), z.null()]);

export type DataTableCellScalar = z.output<typeof DataTableCellScalarSchema>;

/** Structured cell object values (nested scalar maps). */
export const DataTableStructuredCellSchema = z.record(z.string(), DataTableCellScalarSchema);

export type DataTableStructuredCell = z.output<typeof DataTableStructuredCellSchema>;

/** Scalar or shallow object cell value at TanStack / export boundaries. */
export const DataTableCellValueSchema = z.union([DataTableCellScalarSchema, DataTableStructuredCellSchema]);

export type DataTableCellValue = z.output<typeof DataTableCellValueSchema>;

/** Raw cell input accepted by the cell parser (before validation/normalization). */
export type DataTableCellInput = DataTableCellScalar | object | null | undefined;

export function parseDataTableCellValue(raw: DataTableCellInput): DataTableCellValue {
	if (raw === null || raw === undefined) {
		return "";
	}
	const parsed = DataTableCellValueSchema.safeParse(raw);
	return parsed.success ? parsed.data : "";
}

/** Coerce a TanStack cell value (passed through Zod) into a display string. */
export function displayStringFromTanStackValue(raw: DataTableCellInput): string {
	return toDataTableCellString(parseDataTableCellValue(raw));
}

/**
 * Normalize TanStack faceted unique values into string keys for filter UIs.
 * Accepts the opaque faceting map object from TanStack without leaking library types.
 */
export function normalizeFacetedUniqueValues(raw: object | undefined): Map<string, number> {
	const map = new Map<string, number>();
	if (raw === undefined) {
		return map;
	}

	if (raw instanceof Map) {
		for (const [rawKey, count] of raw.entries()) {
			const cellParsed = DataTableCellValueSchema.safeParse(rawKey);
			const countParsed = z.number().safeParse(count);
			const key = cellParsed.success ? toDataTableCellString(cellParsed.data) : "";
			if (countParsed.success) {
				map.set(key, countParsed.data);
			}
		}
		return map;
	}

	const recordParsed = z.record(z.string(), z.number()).safeParse(raw);
	if (recordParsed.success) {
		for (const [key, count] of Object.entries(recordParsed.data)) {
			map.set(key, count);
		}
	}
	return map;
}

export function parseDataTablePersistedPrefs(raw: string): DataTablePersistedPrefs | null {
	try {
		const parsed = DataTablePersistedPrefsSchema.safeParse(JSON.parse(raw));
		return parsed.success ? parsed.data : null;
	} catch {
		return null;
	}
}

export function parseDataTablePrefsPatch(value: DataTablePersistedPrefsPatch): DataTablePersistedPrefsPatch | null {
	const parsed = dataTablePrefsPatchSchema.safeParse(value);
	return parsed.success ? parsed.data : null;
}

export function toDataTableCellString(value: DataTableCellScalar | object): string {
	const scalar = DataTableCellScalarSchema.safeParse(value);
	if (scalar.success) {
		return String(scalar.data);
	}
	return JSON.stringify(value) || "";
}

const dataTableRowFieldSchema = z.union([DataTableCellScalarSchema, DataTableStructuredCellSchema]);

/**
 * One field of a row, for export: a scalar or a flat object as it is, anything else JSON-shaped (a list, a nested
 * object) as itself so it can be written as JSON text, and `""` when the row has no such field.
 *
 * Only the asked-for field is read. Reading the whole row as a record of scalars would fail on any OTHER field that
 * is a list or nested (a tree row's `children`, a user's roles) and empty every cell of that row.
 */
export function readDataTableRowField(row: object, key: string): DataTableCellScalar | object {
	const field = z.object({ [key]: dataTableRowFieldSchema }).safeParse(row);
	// A successful parse has the field (neither schema accepts it missing), so the defaults never apply.
	if (field.success) {
		const { [key]: value = "" } = field.data;
		return value;
	}
	const json = z.object({ [key]: z.json() }).safeParse(row);
	if (!json.success) {
		return "";
	}
	const { [key]: value = "" } = json.data;
	return value;
}

export interface ReconcileDataTablePrefsInput {
	readonly prefs: DataTablePersistedPrefs | null;
	readonly columnIds: readonly string[];
	readonly pageSizeOptions: readonly number[];
	readonly defaultPageSize: number;
	readonly isServerMode: boolean;
}

export interface ReconciledDataTablePrefs {
	readonly columnVisibility: DataTableColumnVisibility;
	readonly pageSize: number;
	readonly sorting: DataTableSorting;
	readonly columnPinning: DataTableColumnPinning;
	/** Saved column order, without ids the table no longer has. Empty means the order the columns are defined in. */
	readonly columnOrder: string[];
	/** Saved column widths, without ids the table no longer has. */
	readonly columnSizing: DataTableColumnSizing;
	/** Saved density, or `undefined` when none was saved (the table's own default applies). */
	readonly density: DataTableDensity | undefined;
}

function reconcilePageSize(saved: number | undefined, pageSizeOptions: readonly number[], defaultPageSize: number): number {
	if (saved === undefined) {
		return defaultPageSize;
	}
	if (pageSizeOptions.includes(saved)) {
		return saved;
	}
	return pageSizeOptions[LIST_SLOT_INDEX.first] ?? defaultPageSize;
}

function reconcileColumnVisibility(saved: DataTableColumnVisibility | undefined, columnIds: readonly string[]): DataTableColumnVisibility {
	if (saved === undefined) {
		return {};
	}
	const allowed = new Set(columnIds);
	const next: DataTableColumnVisibility = {};
	for (const [columnId, visible] of Object.entries(saved)) {
		if (allowed.has(columnId)) {
			next[columnId] = visible;
		}
	}
	return next;
}

function reconcileSorting(saved: DataTableSorting | undefined, columnIds: readonly string[], isServerMode: boolean): DataTableSorting {
	if (isServerMode || saved === undefined) {
		return [];
	}
	const allowed = new Set(columnIds);
	return saved.filter((entry) => allowed.has(entry.id));
}

function reconcileColumnPinning(saved: DataTablePersistedPrefs["columnPinning"], columnIds: readonly string[]): DataTableColumnPinning {
	const allowed = new Set(columnIds);
	const filterIds = (ids: string[] | undefined): string[] => (ids ?? []).filter((id) => allowed.has(id));
	return {
		start: filterIds(saved?.start),
		end: filterIds(saved?.end),
	};
}

function reconcileColumnOrder(saved: readonly string[] | undefined, columnIds: readonly string[]): string[] {
	const allowed = new Set(columnIds);
	return (saved ?? []).filter((id) => allowed.has(id));
}

function reconcileColumnSizing(saved: DataTableColumnSizing | undefined, columnIds: readonly string[]): DataTableColumnSizing {
	const allowed = new Set(columnIds);
	const next: DataTableColumnSizing = {};
	for (const [columnId, size] of Object.entries(saved ?? {})) {
		if (allowed.has(columnId)) {
			next[columnId] = size;
		}
	}
	return next;
}

/** Validates persisted prefs against the live table configuration. */
export function reconcileDataTablePrefs(input: ReconcileDataTablePrefsInput): ReconciledDataTablePrefs {
	const prefs = input.prefs;
	return {
		columnVisibility: reconcileColumnVisibility(prefs?.columnVisibility, input.columnIds),
		pageSize: reconcilePageSize(prefs?.pageSize, input.pageSizeOptions, input.defaultPageSize),
		sorting: reconcileSorting(prefs?.sorting, input.columnIds, input.isServerMode),
		columnPinning: reconcileColumnPinning(prefs?.columnPinning, input.columnIds),
		columnOrder: reconcileColumnOrder(prefs?.columnOrder, input.columnIds),
		columnSizing: reconcileColumnSizing(prefs?.columnSizing, input.columnIds),
		density: prefs?.density,
	};
}
