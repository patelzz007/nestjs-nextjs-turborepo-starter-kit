// @vitest-environment jsdom
// The in-cell editor's way out. Enter commits and steps down, Tab commits and steps right (off the last column it
// stays), Escape cancels; each hands focus back to the grid on the next frame, naming the focused cell as its active
// descendant. Space toggles a checkbox cell and, on a cell that opens nothing, keeps the page from scrolling. Delete
// with nobody listening for changes does nothing.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { CellData, ColumnDef } from "@tanstack/react-table";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { TableEngineContainer, type TableEngineCellsChangeDetails, type TableEngineFeatures, type TableEngineTableLayout } from "../../table-engine/table-engine";
import { TableEngineTable } from "../../table-engine/table-engine-table";
import { TableEngineTestHarness, type TableEngineTestPerson } from "../../table-engine/testing/table-engine-test-harness";
import { TableEngineCellSelection } from "../cell-selection";

type OnCellsChange = (details: TableEngineCellsChangeDetails<TableEngineTestPerson>) => void;

function Toggle(): React.JSX.Element {
	return <input type="checkbox" aria-label="Pick" />;
}

const COLUMNS: ColumnDef<TableEngineFeatures, TableEngineTestPerson>[] = [
	{ id: "pick", header: "Pick", cell: Toggle },
	{ accessorKey: "name", header: "Name", meta: { cellEdit: { control: "text" } } },
	{ accessorKey: "email", header: "Email", meta: { cellEdit: { control: "text" } } },
];

const SELECTION_LAYOUT: TableEngineTableLayout = { cellSelection: true };

class ResizeObserverStub {
	public observe(): void {
		// jsdom: nothing to observe.
	}

	public disconnect(): void {
		// jsdom: nothing to observe.
	}
}

beforeEach((): void => {
	vi.stubGlobal("ResizeObserver", ResizeObserverStub);
	Element.prototype.scrollIntoView = vi.fn();
});

afterEach((): void => {
	cleanup();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

function renderGrid(onCellsChange?: OnCellsChange): void {
	render(
		<TableEngineTestHarness columns={COLUMNS} tableLayout={SELECTION_LAYOUT} {...(onCellsChange === undefined ? {} : { onCellsChange })}>
			{() => (
				<TableEngineContainer>
					<TableEngineTable />
					<TableEngineCellSelection />
				</TableEngineContainer>
			)}
		</TableEngineTestHarness>,
	);
}

function grid(): HTMLElement {
	return screen.getByRole("grid");
}

function cell(columnId: string): HTMLElement {
	const found = document.querySelector<HTMLElement>(`tbody tr[data-row-id] td[data-col-id="${columnId}"]`);
	if (found === null) {
		throw new Error(`no ${columnId} cell`);
	}
	return found;
}

function selectCell(columnId: string): void {
	act((): void => {
		fireEvent.mouseDown(cell(columnId), { button: 0 });
		fireEvent.mouseUp(document);
	});
}

async function press(target: HTMLElement, key: string): Promise<KeyboardEvent> {
	const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
	await act(async (): Promise<void> => {
		target.dispatchEvent(event);
		await Promise.resolve();
	});
	return event;
}

/** Lets the grid's next-frame refocus run. */
async function nextFrame(): Promise<void> {
	await act(
		(): Promise<void> =>
			new Promise<void>((resolve): void => {
				requestAnimationFrame((): void => {
					resolve();
				});
			}),
	);
}

function focusedColumn(): string | null {
	return document.querySelector("td[data-cell-focused]")?.getAttribute("data-col-id") ?? null;
}

describe("the in-cell editor's way out", () => {
	it("commits with Enter and Tab, cancels with Escape, and hands focus back to the grid each time", async (): Promise<void> => {
		const onCellsChange = vi.fn<OnCellsChange>();
		renderGrid(onCellsChange);
		selectCell("name");

		await press(grid(), "F2");
		const editor = await screen.findByRole("textbox");
		act((): void => {
			fireEvent.change(editor, { target: { value: "Renamed" } });
		});
		await press(editor, "Tab");
		await nextFrame();
		expect(onCellsChange).toHaveBeenCalledTimes(1);
		expect(focusedColumn()).toBe("email");
		expect(document.activeElement).toBe(grid());
		expect(grid().getAttribute("aria-activedescendant")).toBe(document.querySelector("td[data-cell-focused]")?.id);

		// Tab off the last column stays put.
		await press(grid(), "F2");
		await press(await screen.findByRole("textbox"), "Tab");
		await nextFrame();
		expect(focusedColumn()).toBe("email");

		await press(grid(), "F2");
		await press(await screen.findByRole("textbox"), "Enter");
		await nextFrame();

		await press(grid(), "F2");
		await press(await screen.findByRole("textbox"), "Escape");
		await nextFrame();
		expect(screen.queryByRole("textbox")).toBeNull();
		expect(document.activeElement).toBe(grid());
	});
});

const LONG_ENOUGH = z.string().min(3);

function rejectShort(value: CellData): string | undefined {
	return LONG_ENOUGH.safeParse(value).success ? undefined : "Too short";
}

const NOTES_COLUMNS: ColumnDef<TableEngineFeatures, TableEngineTestPerson>[] = [
	{ accessorKey: "name", header: "Name", meta: { cellEdit: { control: "textarea" } } },
	{ accessorKey: "email", header: "Email", meta: { cellEdit: { control: "text", validate: rejectShort } } },
];

function renderNotes(onCellsChange: OnCellsChange): void {
	render(
		<TableEngineTestHarness columns={NOTES_COLUMNS} tableLayout={{ cellSelection: true, cellEditEnterAdvance: true }} onCellsChange={onCellsChange}>
			{() => (
				<TableEngineContainer>
					<TableEngineTable />
					<TableEngineCellSelection />
				</TableEngineContainer>
			)}
		</TableEngineTestHarness>,
	);
}

describe("the in-cell editor's keys", () => {
	it("keeps Shift/Alt+Enter as a newline in a textarea, steps up with Shift+Enter elsewhere, and holds a refused value", async (): Promise<void> => {
		const onCellsChange = vi.fn<OnCellsChange>();
		renderNotes(onCellsChange);
		selectCell("name");

		await press(grid(), "F2");
		const area = await screen.findByRole("textbox");
		expect(area.tagName).toBe("TEXTAREA");
		const shiftEnter = new KeyboardEvent("keydown", { key: "Enter", shiftKey: true, bubbles: true, cancelable: true });
		const altEnter = new KeyboardEvent("keydown", { key: "Enter", altKey: true, bubbles: true, cancelable: true });
		await act(async (): Promise<void> => {
			area.dispatchEvent(shiftEnter);
			area.dispatchEvent(altEnter);
			await Promise.resolve();
		});
		expect(shiftEnter.defaultPrevented).toBe(false);
		expect(altEnter.defaultPrevented).toBe(false);
		act((): void => {
			fireEvent.change(area, { target: { value: "Line one\nLine two" } });
		});
		await press(area, "Enter");
		await nextFrame();
		expect(onCellsChange).toHaveBeenCalledTimes(1);

		selectCell("email");
		await press(grid(), "F2");
		const field = await screen.findByRole("textbox");
		act((): void => {
			fireEvent.change(field, { target: { value: "x" } });
		});
		await press(field, "Enter");
		expect(screen.getByText("Too short")).toBeTruthy();
		act((): void => {
			fireEvent.change(field, { target: { value: "long enough" } });
		});
		const up = new KeyboardEvent("keydown", { key: "Enter", shiftKey: true, bubbles: true, cancelable: true });
		await act(async (): Promise<void> => {
			field.dispatchEvent(up);
			await Promise.resolve();
		});
		await nextFrame();
		expect(onCellsChange).toHaveBeenCalledTimes(2);
	});

	it("moves left with Shift+Tab", async (): Promise<void> => {
		renderNotes(vi.fn<OnCellsChange>());
		selectCell("email");
		await press(grid(), "F2");
		const field = await screen.findByRole("textbox");
		const back = new KeyboardEvent("keydown", { key: "Tab", shiftKey: true, bubbles: true, cancelable: true });
		await act(async (): Promise<void> => {
			field.dispatchEvent(back);
			await Promise.resolve();
		});
		await nextFrame();
		expect(focusedColumn()).toBe("name");
	});
});

describe("Space and Delete on a cell", () => {
	it("toggles a checkbox cell, keeps Space from scrolling elsewhere, and clears nothing without a listener", async (): Promise<void> => {
		renderGrid();
		selectCell("pick");
		const [checkbox] = screen.getAllByRole("checkbox", { name: "Pick" });
		expect(checkbox).toBeDefined();

		expect((await press(grid(), " ")).defaultPrevented).toBe(true);
		expect(checkbox instanceof HTMLInputElement && checkbox.checked).toBe(true);

		selectCell("name");
		expect((await press(grid(), " ")).defaultPrevented).toBe(true);
		expect((await press(grid(), "Delete")).defaultPrevented).toBe(false);
	});
});
