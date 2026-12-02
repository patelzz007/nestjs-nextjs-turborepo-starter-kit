// @vitest-environment jsdom
// DataTable at its edges. In a tree, the detail panel opens for a child row too, not only for a top-level one. A
// server table past its first page with nothing on it keeps the pager (and the "nothing matches" state) instead of
// the empty state; an empty server table on its first page shows the empty state. Virtualized rows take an estimated
// row height and virtual columns. A heading may carry only a description. An error over rows already on screen has
// no retry button when there is nothing to retry. Cards fade while refreshing and say "nothing matches" for a search
// that hides every row. With `trigger: "click"` one click opens a cell's editor.
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { UI_KIT_LABELS_EN } from "@workspace/ui/lib/labels/en";
import { createDataTableQuery } from "@workspace/ui-kit-logic";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { UiKitTestProviders } from "../../testing/ui-kit-test-providers";
import { DataTable, type DataTableColumns, type DataTableProps } from "../data-table";

interface Folder {
	readonly id: string;
	readonly name: string;
	readonly children?: Folder[];
}

interface Invoice {
	readonly id: string;
	readonly customer: string;
}

const FOLDERS: readonly Folder[] = [{ id: "root", name: "Projects", children: [{ id: "child", name: "Invoices" }] }];
const FOLDER_COLUMNS: DataTableColumns<Folder> = [{ accessorKey: "name", header: "Name" }];

const INVOICES: readonly Invoice[] = [
	{ id: "inv-1", customer: "Aisha" },
	{ id: "inv-2", customer: "Ben" },
];
const INVOICE_COLUMNS: DataTableColumns<Invoice> = [{ accessorKey: "customer", header: "Customer", meta: { cellEdit: {} } }];

const PAGE_SIZE = 10;
const SECOND_PAGE = 1;
const ESTIMATED_ROW_HEIGHT = 48;
/** The editing controller is its own module, loaded on demand: under a busy test run that import takes a while. */
const EDITOR_LOAD_WAIT = { timeout: 10_000 };

function getFolderId(folder: Folder): string {
	return folder.id;
}

function getFolderChildren(folder: Folder): Folder[] | undefined {
	return folder.children;
}

function renderFolderDetail(folder: Folder): React.ReactNode {
	return <p>{`Details of ${folder.name}`}</p>;
}

function getInvoiceId(invoice: Invoice): string {
	return invoice.id;
}

function invoiceCard(invoice: Invoice): React.ReactNode {
	return <article>{invoice.customer}</article>;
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

/** Every media query matches but print; `desktop: false` also turns the wide-viewport query off (cards). */
function stubViewport(desktop: boolean): void {
	vi.stubGlobal("matchMedia", (query: string): Pick<MediaQueryList, "matches" | "media" | "addEventListener" | "removeEventListener"> => ({
		matches: query !== "print" && (desktop || !query.includes("min-width")),
		media: query,
		addEventListener: noop,
		removeEventListener: noop,
	}));
}

function renderInvoices(overrides: Partial<DataTableProps<Invoice>> = {}): void {
	render(<DataTable data={INVOICES} columns={INVOICE_COLUMNS} getRowId={getInvoiceId} {...overrides} />, { wrapper: UiKitTestProviders });
}

function serverSource(pageIndex: number, totalCount: number, search = ""): NonNullable<DataTableProps<Invoice>["source"]> {
	return { mode: "server", totalCount, query: { ...createDataTableQuery(PAGE_SIZE), pageIndex, search }, onQueryChange: noop };
}

beforeEach((): void => {
	vi.stubGlobal("ResizeObserver", ResizeObserverStub);
	stubViewport(true);
	Object.defineProperty(HTMLElement.prototype, "getAnimations", { configurable: true, value: noAnimations });
	Element.prototype.scrollIntoView = vi.fn();
});

afterEach((): void => {
	cleanup();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
	Reflect.deleteProperty(HTMLElement.prototype, "getAnimations");
});

describe("DataTable edges", () => {
	it("opens the detail panel for a child row of a tree", (): void => {
		render(
			<DataTable
				data={FOLDERS}
				columns={FOLDER_COLUMNS}
				getRowId={getFolderId}
				tree={{ getSubRows: getFolderChildren, defaultExpanded: true }}
				detail={{ mode: "panel", render: renderFolderDetail }}
			/>,
			{ wrapper: UiKitTestProviders },
		);

		act((): void => {
			fireEvent.click(screen.getByText("Projects"));
		});
		expect(screen.getByText("Details of Projects")).toBeTruthy();

		// Regression: the panel looked the open row up among the top-level rows only, so a child's never opened.
		act((): void => {
			fireEvent.click(screen.getByText("Invoices"));
		});
		expect(screen.getByText("Details of Invoices")).toBeTruthy();
	});

	it("keeps the pager on an empty server page past the first, and shows the empty state on an empty first page", (): void => {
		renderInvoices({ data: [], source: serverSource(SECOND_PAGE, 0) });
		expect(screen.getByRole("button", { name: /previous/iu })).toBeTruthy();
		cleanup();

		renderInvoices({ data: [], source: serverSource(0, 0), emptyState: { title: "No invoices yet" } });
		expect(screen.getByText("No invoices yet")).toBeTruthy();
		expect(screen.queryByRole("button", { name: /previous/iu })).toBeNull();
	});

	it("virtualizes rows at an estimated height, with virtual columns", (): void => {
		renderInvoices({ virtualize: { rows: true, columns: true, estimateRowHeight: ESTIMATED_ROW_HEIGHT } });

		// jsdom lays nothing out, so the virtualizer draws the header and an empty window of rows.
		expect(screen.getByRole("columnheader", { name: "Customer" })).toBeTruthy();
		expect(document.querySelector('[data-slot="table-engine-table-body"]')).not.toBeNull();
	});

	it("shows a heading with only a description", (): void => {
		renderInvoices({ heading: { description: "Every invoice sent" } });

		expect(screen.getByText("Every invoice sent")).toBeTruthy();
		expect(document.querySelector('[data-slot="card-title"]')).toBeNull();
	});

	it("says what went wrong over the rows on screen, with no retry when there is nothing to retry", (): void => {
		renderInvoices({ status: { error: "The list could not be refreshed." } });

		expect(screen.getByRole("alert").textContent).toContain("The list could not be refreshed.");
		expect(screen.queryByRole("button", { name: /retry/iu })).toBeNull();
		expect(screen.getByText("Aisha")).toBeTruthy();
	});

	it("fades the cards while refreshing, and says nothing matches when a search hides every row", (): void => {
		stubViewport(false);
		renderInvoices({ mobileCard: invoiceCard, status: { loading: "refreshing" } });
		expect(screen.getAllByRole("article")).toHaveLength(INVOICES.length);
		expect(screen.getAllByRole("article").at(0)?.closest(".space-y-4")?.className).toContain("opacity-60");
		cleanup();

		renderInvoices({ mobileCard: invoiceCard, data: [], source: serverSource(0, 0, "zzz") });
		expect(screen.queryByRole("article")).toBeNull();
		expect(screen.getByRole("button", { name: /clear/iu })).toBeTruthy();
	});

	it("puts a tick beside each selectable card, and opens a card only on its own Enter or Space", (): void => {
		stubViewport(false);
		const onRowClick = vi.fn<(invoice: Invoice) => void>();
		function cardWithButton(invoice: Invoice): React.ReactNode {
			return (
				<article>
					{invoice.customer}
					<button type="button">{`Share ${invoice.customer}`}</button>
				</article>
			);
		}
		renderInvoices({ mobileCard: cardWithButton, selection: {}, onRowClick });
		expect(screen.getAllByRole("checkbox", { name: "Select row" }).length).toBeGreaterThanOrEqual(INVOICES.length);
		const firstCard = screen.getAllByRole("article").at(0)?.closest<HTMLElement>("[role=button]");
		if (firstCard === null || firstCard === undefined) {
			throw new Error("no clickable card");
		}

		// A key on a button inside the card is that button's, and a key that activates nothing does nothing.
		fireEvent.keyDown(screen.getAllByRole("button", { name: /^Share / }).at(0) ?? document.body, { key: "Enter" });
		fireEvent.keyDown(firstCard, { key: "a" });
		expect(onRowClick).not.toHaveBeenCalled();

		fireEvent.keyDown(firstCard, { key: " " });
		expect(onRowClick).toHaveBeenCalledTimes(1);
	});

	it("offers select-all above the cards before anything is ticked, with nothing to clear yet", (): void => {
		stubViewport(false);
		renderInvoices({ mobileCard: invoiceCard, selection: {} });

		const bar = document.querySelector<HTMLElement>('[data-slot="data-table-selection-bar"]');
		expect(bar?.textContent).toContain(UI_KIT_LABELS_EN.dataTable.mobileSelectAll);
		expect(screen.queryByRole("button", { name: UI_KIT_LABELS_EN.dataTable.clearSelection })).toBeNull();
	});

	it("opens a cell's editor with one click when the trigger is a click", async (): Promise<void> => {
		renderInvoices({ editing: { onCellEdit: noop, trigger: "click" } });
		const cell = document.querySelector<HTMLElement>('tr[data-row-id="inv-1"] td[data-col-id="customer"]');
		if (cell === null) {
			throw new Error("no cell");
		}

		const editor = await waitFor((): HTMLElement => {
			fireEvent.mouseDown(cell, { button: 0 });
			fireEvent.mouseUp(document);
			fireEvent.click(cell);
			return screen.getByRole("textbox", { name: "Customer" });
		}, EDITOR_LOAD_WAIT);

		expect(editor).toHaveProperty("value", "Aisha");
	});
});
