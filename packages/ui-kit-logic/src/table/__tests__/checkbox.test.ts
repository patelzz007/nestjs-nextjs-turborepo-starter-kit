import { describe, expect, it } from "vitest";
import { LIST_SLOT_INDEX } from "@workspace/shared";

import { includesExportFormat, resolveDataTableCheckboxConfig } from "../checkbox";
import type { DataTableLabels } from "../labels";

const labels: DataTableLabels = {
	actionsMenuTitle: "Actions",
	openRowMenu: "Open row menu",
	actionsColumnHeader: "Actions",
	searchPlaceholder: "Search",
	searchAriaLabel: "Search rows",
	clearSearchAriaLabel: "Clear search",
	noDataTitle: "No data",
	noDataDescription: "No data",
	noResultsTitle: "No results",
	noResultsDescription: "No results",
	clearFilters: "Clear filters",
	selectAllAriaLabel: "Select all",
	selectRowAriaLabel: "Select row",
	selectAllPageRowsSelected: "All {pageCount} rows on this page are selected.",
	selectAllFilteredRows: "Select all {totalCount} rows",
	selectedRowCount: "1 row selected",
	selectedRowsCount: "{count} rows selected",
	allRowsSelected: "All {totalCount} rows selected",
	clearSelection: "Clear",
	deleteSelected: "Delete selected",
	mobileSelectAll: "Select all",
	export: "Export",
	exportAs: "Export as",
	exportCsv: "CSV",
	exportCsvDescription: "Comma-separated values",
	exportJson: "JSON",
	exportJsonDescription: "JavaScript object notation",
	exportPdf: "PDF",
	exportPdfDescription: "Portable document format",
	exportSpreadsheet: "Spreadsheet",
	exportSpreadsheetDescription: "Excel-compatible .xls",
	columnsToggle: "Columns",
	resultsCount: "{filtered} of {total} results",
	showingResults: "Showing {from} to {to} of {total} results",
	showingPageCount: "Showing {count} results",
	pageOfTotal: "Page {page} of {totalPages}",
	showPerPage: "Show",
	perPage: "per page",
	firstPageAriaLabel: "First page",
	previousPageAriaLabel: "Previous page",
	nextPageAriaLabel: "Next page",
	lastPageAriaLabel: "Last page",
	goToPageAriaLabel: "Go to page {page}",
	pinColumnAriaLabel: "Pin column",
	unpinColumnAriaLabel: "Unpin column",
	exportCurrentPage: "Current page (CSV)",
	exportCurrentPageDescription: "Exports only the rows visible on this page",
	loadingTableAriaLabel: "Loading table data",
	filterAll: "All",
	filterOptionCount: "{label} ({count})",
	retry: "Try again",
	densityToggle: "Density",
	densityCompact: "Compact",
	densityComfortable: "Comfortable",
	densitySpacious: "Spacious",
	clearDateRange: "Clear dates",
	rowActionPending: "{label}…",
	rowActionFailed: "{label} failed. Try again",
	exportDialogTitle: "Export rows",
	exportDialogFormat: "Format",
	exportDialogRows: "Rows",
	exportDialogColumns: "Columns",
	exportScopeSelected: "Ticked rows ({count})",
	exportScopeMatching: "Rows that match ({count})",
	exportScopeAll: "Every row ({count})",
	exportDialogConfirm: "Export {count} rows",
	exportDialogCancel: "Cancel",
	editUndo: "Undo",
	editRedo: "Redo",
	cellEditFailed: "Could not save {column}. The old value is back.",
	detailPanelLabel: "Row details",
	detailPanelClose: "Close details",
	detailPanelPrevious: "Previous row",
	detailPanelNext: "Next row",
};

interface DemoRow {
	id: number;
	name: string;
}

describe("resolveDataTableCheckboxConfig", () => {
	it("disables selection, bulk actions and export when checkbox is undefined", () => {
		const resolved = resolveDataTableCheckboxConfig<DemoRow, null>({
			checkbox: undefined,
			labels,
			deleteSelectedIcon: null,
		});

		expect(resolved.enableBulkSelection).toBe(false);
		expect(resolved.bulkActions).toHaveLength(0);
		expect(resolved.exportable).toBe(false);
		expect(resolved.exportFormats).toEqual([]);
		expect(resolved.exportFilename).toBeUndefined();
	});

	it("enables selection without bulk actions or export when checkbox is true", () => {
		const resolved = resolveDataTableCheckboxConfig<DemoRow, null>({
			checkbox: true,
			labels,
			deleteSelectedIcon: null,
		});

		expect(resolved.enableBulkSelection).toBe(true);
		expect(resolved.bulkActions).toHaveLength(0);
		expect(resolved.exportable).toBe(false);
		expect(resolved.exportFormats).toEqual([]);
	});

	it("hands the selected rows to onDeleteAll, and knows which export formats are on", async () => {
		const deleted: DemoRow[] = [];
		const resolved = resolveDataTableCheckboxConfig<DemoRow, null>({
			checkbox: {
				onDeleteAll: (rows): void => {
					deleted.push(...rows);
				},
				export: ["csv"],
			},
			labels,
			deleteSelectedIcon: null,
		});
		const [deleteAction] = resolved.bulkActions;
		await deleteAction?.onClick([{ id: 1, name: "One" }], { selectAllPages: false, totalMatchingRows: 1 });
		expect(deleted).toHaveLength(1);
		expect(includesExportFormat(resolved.exportFormats, "csv")).toBe(true);
		expect(includesExportFormat(resolved.exportFormats, "json")).toBe(false);
	});

	it("adds delete action and export formats from checkbox config", () => {
		const resolved = resolveDataTableCheckboxConfig<DemoRow, null>({
			checkbox: {
				onDeleteAll: (): void => undefined,
				export: ["csv", "json"],
				exportFilename: "rows.csv",
			},
			labels,
			deleteSelectedIcon: null,
		});

		expect(resolved.enableBulkSelection).toBe(true);
		expect(resolved.bulkActions).toHaveLength(1);
		expect(resolved.bulkActions[LIST_SLOT_INDEX.first]?.key).toBe("delete-selected");
		expect(resolved.bulkActions[LIST_SLOT_INDEX.first]?.label).toBe("Delete selected");
		expect(resolved.exportable).toBe(true);
		expect(resolved.exportFormats).toEqual(["csv", "json"]);
		expect(resolved.exportFilename).toBe("rows.csv");
	});

	it("appends custom bulk actions after delete and enables every format for export: true", () => {
		const resolved = resolveDataTableCheckboxConfig<DemoRow, null>({
			checkbox: {
				onDeleteAll: (): void => undefined,
				bulkActions: [{ key: "custom", label: "Custom", onClick: (): void => undefined }],
				export: true,
				exportableColumns: ["name"],
			},
			labels,
			deleteSelectedIcon: null,
		});

		expect(resolved.bulkActions.map((action) => action.key)).toEqual(["delete-selected", "custom"]);
		expect(resolved.exportable).toBe(true);
		expect(resolved.exportFormats).toEqual(["csv", "json", "pdf", "xlsx"]);
		expect(resolved.exportableColumns).toEqual(["name"]);
	});

	it("disables selection when checkbox is false", () => {
		const resolved = resolveDataTableCheckboxConfig<DemoRow, null>({
			checkbox: false,
			labels,
			deleteSelectedIcon: null,
		});

		expect(resolved.enableBulkSelection).toBe(false);
		expect(resolved.exportable).toBe(false);
	});
});
