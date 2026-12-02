// The table's less-travelled paths: a failing bulk action or export, clearing a server table's filters, a row action
// without an icon, a columns menu without pinning, and a table without columns.
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import type { DataTableClientPagination } from "@workspace/ui-kit-logic";
import * as React from "react";

import type { DataTableExportFile } from "../../lib/data-table";
import { SHEET_MOTION } from "../../lib/motion";
import { DataTable, type DataTableColumn, type DataTableProps } from "../data-table";

interface Invoice {
	readonly id: string;
	readonly merchant: string;
}

const INVOICES: readonly Invoice[] = [
	{ id: "INV-001", merchant: "Acme Coffee" },
	{ id: "INV-002", merchant: "Bayview Books" },
];

const COLUMNS: readonly DataTableColumn<Invoice>[] = [
	{ id: "id", header: "Invoice", value: (row: Invoice): string => row.id },
	{ id: "merchant", header: "Merchant", value: (row: Invoice): string => row.merchant },
];

function invoiceId(row: Invoice): string {
	return row.id;
}

const CLIENT: DataTableClientPagination<Invoice> = { mode: "client", getRowId: invoiceId };

function table(overrides: Partial<DataTableProps<Invoice>> = {}): React.JSX.Element {
	return <DataTable<Invoice> data={INVOICES} columns={COLUMNS} pagination={CLIENT} {...overrides} />;
}

async function settle(): Promise<void> {
	await act(async (): Promise<void> => {
		jest.advanceTimersByTime(SHEET_MOTION.exit.duration);
		await Promise.resolve();
	});
}

beforeEach((): void => {
	jest.useFakeTimers();
});

afterEach((): void => {
	jest.useRealTimers();
});

describe("DataTable edges", () => {
	it("keeps the selection when a bulk action fails, so it can be retried", async () => {
		const onClick = jest.fn((): Promise<void> => Promise.reject(new Error("offline")));
		await render(table({ checkbox: { bulkActions: [{ key: "remind", label: "Send reminder", onClick }] } }));

		await fireEvent.press(screen.getByRole("checkbox", { name: "Select INV-001" }));
		await fireEvent.press(screen.getByRole("button", { name: "Send reminder" }));
		await settle();

		expect(onClick).toHaveBeenCalledTimes(1);
		expect(screen.getByText("1 row selected")).toBeOnTheScreen();
	});

	it("leaves a failed export to the exporter", async () => {
		const exporter = jest.fn((_file: DataTableExportFile): Promise<void> => Promise.reject(new Error("dismissed")));
		await render(table({ exporter, checkbox: { export: ["csv"] } }));

		await fireEvent.press(screen.getByRole("button", { name: /^Export/u }));
		await fireEvent.press(screen.getByRole("menuitem", { name: /^CSV/u }));
		await settle();

		expect(exporter).toHaveBeenCalledTimes(1);
	});

	it("asks the parent to clear a server table's filters", async () => {
		const onClearFilters = jest.fn();
		await render(
			table({
				data: [],
				pagination: { mode: "server", totalCount: 0, pageIndex: 0, pageSize: 10, onPageChange: jest.fn(), getRowId: invoiceId, isFiltered: true, onClearFilters },
			}),
		);

		await fireEvent.press(screen.getByRole("button", { name: "Clear filters" }));

		expect(onClearFilters).toHaveBeenCalledTimes(1);
	});

	it("runs a row action that has no icon", async () => {
		const onPress = jest.fn<undefined, [Invoice]>();
		await render(table({ actions: [{ key: "view", label: "View", description: "Open the invoice", onPress }] }));

		await fireEvent.press(screen.getByRole("button", { name: /^Open row menu, INV-002/u }));
		await fireEvent.press(screen.getByRole("menuitem", { name: "View, Open the invoice" }));
		await settle();

		expect(onPress).toHaveBeenCalledWith(INVOICES.at(1));
	});

	it("offers only hiding in the columns menu when pinning is off", async () => {
		await render(table({ enableColumnVisibility: true }));

		await fireEvent.press(screen.getByRole("button", { name: /^Columns/u }));

		expect(screen.getByRole("checkbox", { name: "Merchant" })).toBeOnTheScreen();
		expect(screen.queryByRole("checkbox", { name: "Pin Merchant" })).toBeNull();
	});

	it("names each row by its id when the table has no columns", async () => {
		await render(table({ columns: [], checkbox: {} }));

		expect(screen.getByRole("checkbox", { name: "Select INV-001" })).toBeOnTheScreen();
	});
});
