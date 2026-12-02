// @vitest-environment jsdom
// The data table examples' own handlers, used the way a reader does: ticking rows and running a bulk action or
// deleting them, a row menu's View, Duplicate and Delete, and a cell edited in place. Each example keeps its rows in
// state, so what a handler did shows in the table.
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DataTable3Example } from "@/components/component-showcase/examples/data-table/data-table-3";
import { DataTable4Example } from "@/components/component-showcase/examples/data-table/data-table-4";
import { DataTable6Example } from "@/components/component-showcase/examples/data-table/data-table-6";
import { DataTable29Example } from "@/components/component-showcase/examples/data-table/data-table-29";
import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

/** The editing controller is its own module, loaded on demand: under a busy run that import takes a while. */
const EDITOR_LOAD_WAIT = { timeout: 10_000 };
/** Room for the editor's load on top of the table's own render. */
const TEST_TIMEOUT_MS = 30_000;
/** Wider than the card breakpoint, so a table with phone cards draws its rows. */
const DESKTOP_TABLE_WIDTH_PX = 1200;

afterEach((): void => {
	cleanup();
});

function cell(rowId: string, columnId: string): HTMLElement {
	const found = document.querySelector<HTMLElement>(`tr[data-row-id="${rowId}"] td[data-col-id="${columnId}"]`);
	if (found === null) {
		throw new Error(`no cell ${rowId} / ${columnId}`);
	}
	return found;
}

/**
 * Focuses a cell and opens its editor, once the editing controller (its own module, loaded on demand) has mounted:
 * it marks itself with `[data-slot=cell-selection]`. The cell is pressed once, as a person would.
 *
 * Example 29's edit follows "Mark done", whose row checkbox tick animates out a frame later. The editor used to
 * cancel itself on ANY change in the table body, so on a busy run, where that frame landed while the editor was
 * open, the edit was thrown away. The editor now cancels only when its own cell moves or goes (regression test:
 * packages/ui cell-selection-editor-place).
 */
async function openEditor(rowId: string, columnId: string, name: string): Promise<HTMLElement> {
	await waitFor((): void => {
		expect(document.querySelector("[data-slot=cell-selection]")).not.toBeNull();
	}, EDITOR_LOAD_WAIT);
	fireEvent.mouseDown(cell(rowId, columnId), { button: 0 });
	fireEvent.mouseUp(document);
	fireEvent.keyDown(screen.getByRole("grid"), { key: "Enter" });
	return screen.findByRole("textbox", { name }, EDITOR_LOAD_WAIT);
}

/** Opens a cell's editor, types `text` and commits it with Enter, then waits for the row to show it. */
async function editCell(rowId: string, columnId: string, name: string, text: string): Promise<void> {
	const editor = await openEditor(rowId, columnId, name);
	fireEvent.change(editor, { target: { value: text } });
	fireEvent.keyDown(editor, { key: "Enter" });
	await waitFor((): void => {
		expect(cell(rowId, columnId).textContent).toContain(text);
	}, EDITOR_LOAD_WAIT);
}

function firstRowBox(): HTMLElement {
	const [box] = screen.getAllByRole("checkbox", { name: "Select row" });
	if (box === undefined) {
		throw new Error("no row to tick");
	}
	return box;
}

function firstRowMenu(): HTMLElement {
	const [menu] = screen.getAllByRole("button", { name: "Open row menu" });
	if (menu === undefined) {
		throw new Error("no row menu");
	}
	return menu;
}

/** The id of the first body row on screen, whatever the example sorts by, once the table has drawn its rows. */
function firstRowId(): Promise<string> {
	return waitFor((): string => {
		const id = document.querySelector<HTMLElement>("tbody tr[data-row-id]")?.dataset.rowId;
		if (id === undefined) {
			throw new Error("no rows");
		}
		return id;
	}, EDITOR_LOAD_WAIT);
}

describe("DataTable example 4 bulk selection", () => {
	installJsdomUiShims();

	it(
		"marks the ticked rows done, then deletes them",
		async () => {
			render(<DataTable4Example />, { wrapper: UiKitTestProviders });
			const ticked = await firstRowId();

			fireEvent.click(firstRowBox());
			fireEvent.click(await screen.findByRole("button", { name: /Mark done/u }));
			await waitFor((): void => {
				expect(document.querySelector(`tr[data-row-id="${ticked}"]`)?.textContent).toContain("Done");
			});

			// A bulk action clears the ticks: tick the row again to delete it.
			fireEvent.click(firstRowBox());
			fireEvent.click(await screen.findByRole("button", { name: "Delete selected" }));
			await waitFor((): void => {
				expect(document.querySelector(`tr[data-row-id="${ticked}"]`)).toBeNull();
			});
		},
		TEST_TIMEOUT_MS,
	);
});

describe("DataTable example 6 inline editing", () => {
	installJsdomUiShims();

	it(
		"writes an edited cell back into its row, and leaves the other rows alone",
		async () => {
			render(<DataTable6Example />, { wrapper: UiKitTestProviders });
			const edited = await firstRowId();

			await editCell(edited, "reviewer", "Reviewer", "Ada Lovelace");

			expect(screen.getAllByText("Ada Lovelace")).toHaveLength(1);
		},
		TEST_TIMEOUT_MS,
	);
});

describe("DataTable example 29, every feature at once", () => {
	installJsdomUiShims();

	// This example draws phone cards when its box is narrow, and jsdom lays nothing out (every box is 0 wide); the
	// table rows are what is under test here, so the table's own box reports a desktop width.
	beforeEach((): void => {
		// Every other box keeps jsdom's own answer: an empty rectangle.
		vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function tableWidth(this: Element): DOMRect {
			return this.getAttribute("data-slot") === "data-table" ? new DOMRect(0, 0, DESKTOP_TABLE_WIDTH_PX, 600) : new DOMRect();
		});
	});

	afterEach((): void => {
		vi.restoreAllMocks();
	});

	it(
		"marks ticked rows done and deletes them, edits a cell in place, and duplicates, views and deletes from a row menu",
		async () => {
			render(<DataTable29Example />, { wrapper: UiKitTestProviders });
			const first = await firstRowId();

			fireEvent.click(firstRowBox());
			fireEvent.click(await screen.findByRole("button", { name: /Mark done/u }));
			await waitFor((): void => {
				expect(document.querySelector(`tr[data-row-id="${first}"]`)?.textContent).toContain("Done");
			});

			await editCell(first, "reviewer", "Reviewer", "Grace Hopper");

			const [menu] = screen.getAllByRole("button", { name: "Open section row menu" });
			fireEvent.click(menu ?? document.body);
			fireEvent.click(await screen.findByRole("menuitem", { name: /^Duplicate/u }));
			const [viewMenu] = screen.getAllByRole("button", { name: "Open section row menu" });
			fireEvent.click(viewMenu ?? document.body);
			fireEvent.click(await screen.findByRole("menuitem", { name: /^View/u }));
			const [deleteMenu] = screen.getAllByRole("button", { name: "Open section row menu" });
			fireEvent.click(deleteMenu ?? document.body);
			fireEvent.click(await screen.findByRole("menuitem", { name: /^Delete/u }));

			fireEvent.click(firstRowBox());
			fireEvent.click(await screen.findByRole("button", { name: "Delete selected" }));
			await waitFor((): void => {
				expect(document.querySelector(`tr[data-row-id="${first}"]`)).toBeNull();
			});
		},
		TEST_TIMEOUT_MS,
	);
});

describe("DataTable example 3 row actions", () => {
	installJsdomUiShims();

	it("views a section, duplicates it under itself, and deletes it", async () => {
		render(<DataTable3Example />, { wrapper: UiKitTestProviders });

		fireEvent.click(firstRowMenu());
		fireEvent.click(await screen.findByRole("menuitem", { name: /^View/u }));

		fireEvent.click(firstRowMenu());
		fireEvent.click(await screen.findByRole("menuitem", { name: /^Duplicate/u }));
		await waitFor((): void => {
			expect(screen.getByText("Cover page (copy)")).toBeTruthy();
		});

		fireEvent.click(firstRowMenu());
		fireEvent.click(await screen.findByRole("menuitem", { name: /^Delete/u }));
		await waitFor((): void => {
			expect(document.querySelector('tr[data-row-id="s-1"]')).toBeNull();
		});
	});
});
