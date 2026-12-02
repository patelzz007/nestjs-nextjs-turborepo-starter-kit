// @vitest-environment jsdom
// The export dialog on its quieter paths. A caller who allows no formats gets no format choice (CSV is used).
// Closing the dialog without exporting changes nothing, and opening it again starts from the table as it is.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createDataTableQuery } from "@workspace/ui-kit-logic";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { UiKitTestProviders } from "../../testing/ui-kit-test-providers";
import { DataTable, type DataTableColumns } from "../data-table";

interface Invoice {
	readonly id: string;
	readonly customer: string;
}

const INVOICES: readonly Invoice[] = [
	{ id: "inv-1", customer: "Aisha" },
	{ id: "inv-2", customer: "Ben" },
];

const COLUMNS: DataTableColumns<Invoice> = [{ accessorKey: "customer", header: "Customer" }];

/** The first page of ten, as a server-paged table asks for it. */
const PAGE_SIZE = 10;
const SERVER_QUERY = createDataTableQuery(PAGE_SIZE);

function getRowId(invoice: Invoice): string {
	return invoice.id;
}

function noop(): void {
	// Nothing to do: a stub listener.
}

class ResizeObserverStub {
	public observe(): void {
		noop();
	}

	public unobserve(): void {
		noop();
	}

	public disconnect(): void {
		noop();
	}
}

function noAnimations(): Animation[] {
	return [];
}

beforeEach((): void => {
	vi.stubGlobal("ResizeObserver", ResizeObserverStub);
	vi.stubGlobal("matchMedia", (query: string): Pick<MediaQueryList, "matches" | "media" | "addEventListener" | "removeEventListener"> => ({
		matches: query !== "print",
		media: query,
		addEventListener: noop,
		removeEventListener: noop,
	}));
	Object.defineProperty(HTMLElement.prototype, "getAnimations", { configurable: true, value: noAnimations });
	Element.prototype.scrollIntoView = vi.fn();
});

afterEach((): void => {
	cleanup();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
	Reflect.deleteProperty(HTMLElement.prototype, "getAnimations");
});

function openExportDialog(): Promise<HTMLElement> {
	fireEvent.click(screen.getByRole("button", { name: "Export" }));
	return screen.findByRole("dialog", { name: "Export rows" });
}

describe("DataTable export dialog edges", () => {
	it("offers no format to pick when none is allowed, and closes without exporting", async (): Promise<void> => {
		render(<DataTable data={INVOICES} columns={COLUMNS} getRowId={getRowId} exporting={{ mode: "dialog", formats: [] }} />, { wrapper: UiKitTestProviders });

		const dialog = await openExportDialog();
		expect(within(dialog).queryAllByRole("radio", { name: /CSV|JSON/u })).toHaveLength(0);
		expect(within(dialog).getByRole("checkbox", { name: "Customer" })).toBeTruthy();

		act((): void => {
			fireEvent.keyDown(dialog, { key: "Escape" });
		});
		await waitFor((): void => {
			expect(screen.queryByRole("dialog", { name: "Export rows" })).toBeNull();
		});

		const reopened = await openExportDialog();
		expect(within(reopened).getByRole("button", { name: "Export 2 rows" })).toBeTruthy();
	});

	it("counts no rows for every row once the table turns server-paged, which never holds them all", async (): Promise<void> => {
		const { rerender } = render(<DataTable data={INVOICES} columns={COLUMNS} getRowId={getRowId} exporting={{ mode: "dialog" }} />, { wrapper: UiKitTestProviders });
		const dialog = await openExportDialog();
		fireEvent.click(within(dialog).getByRole("radio", { name: "Every row (2)" }));
		expect(within(dialog).getByRole("button", { name: "Export 2 rows" })).toBeTruthy();

		rerender(
			<DataTable
				data={INVOICES}
				columns={COLUMNS}
				getRowId={getRowId}
				exporting={{ mode: "dialog" }}
				source={{ mode: "server", totalCount: 40, query: SERVER_QUERY, onQueryChange: noop }}
			/>,
		);

		expect(within(dialog).queryByRole("radio", { name: /Every row/u })).toBeNull();
		expect(within(dialog).getByRole("button", { name: "Export 0 rows" }).hasAttribute("disabled")).toBe(true);
	});
});
