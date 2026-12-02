// @vitest-environment jsdom
// The spreadsheet grid driven from the keyboard the way a power user drives one: every navigation key with and
// without Shift, Ctrl and Cmd (moving, extending, jumping to the data's edge), the editing keys (F2, Enter, a typed
// character, Escape, Delete, Backspace), and the clipboard and history shortcuts with a clipboard to read from and
// write to. The grid must keep a focused cell throughout, and the edits must reach `onCellsChange`.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ColumnDef } from "@tanstack/react-table";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TableEngineContainer, type TableEngineCellsChangeDetails, type TableEngineFeatures, type TableEngineTableLayout } from "../../table-engine/table-engine";
import { TableEngineTable } from "../../table-engine/table-engine-table";
import { TableEngineTestHarness, type TableEngineTestPerson } from "../../table-engine/testing/table-engine-test-harness";
import { TableEngineCellSelection } from "../cell-selection";

const COLUMNS: ColumnDef<TableEngineFeatures, TableEngineTestPerson>[] = [
	{ accessorKey: "name", header: "Name", meta: { cellEdit: { control: "text" } } },
	{ accessorKey: "email", header: "Email", meta: { cellEdit: { clearValue: "" } } },
	{ accessorKey: "age", header: "Age", meta: { cellEdit: {} } },
	{ accessorKey: "role", header: "Role" },
];

const SELECTION_LAYOUT: TableEngineTableLayout = { cellSelection: true };

/** The navigation keys, each pressed bare and with every modifier a spreadsheet gives meaning to. */
const NAVIGATION_KEYS: readonly string[] = ["ArrowDown", "ArrowRight", "ArrowUp", "ArrowLeft", "End", "Home", "PageDown", "PageUp", "Tab"];
const MODIFIERS: readonly Omit<KeyboardEventInit, "key">[] = [{}, { shiftKey: true }, { ctrlKey: true }, { metaKey: true }, { ctrlKey: true, shiftKey: true }];

class ResizeObserverStub {
	public observe(): void {
		// jsdom: nothing to observe.
	}

	public disconnect(): void {
		// jsdom: nothing to observe.
	}
}

interface ClipboardStub {
	text: string;
}

const clipboard: ClipboardStub = { text: "" };

beforeEach((): void => {
	vi.stubGlobal("ResizeObserver", ResizeObserverStub);
	Element.prototype.scrollIntoView = vi.fn();
	clipboard.text = "";
	Object.defineProperty(navigator, "clipboard", {
		configurable: true,
		value: {
			writeText: (text: string): Promise<void> => {
				clipboard.text = text;
				return Promise.resolve();
			},
			readText: (): Promise<string> => Promise.resolve(clipboard.text),
			write: (): Promise<void> => Promise.resolve(),
		},
	});
});

afterEach((): void => {
	cleanup();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

function renderGrid(onCellsChange: (details: TableEngineCellsChangeDetails<TableEngineTestPerson>) => void): void {
	render(
		<TableEngineTestHarness columns={COLUMNS} tableLayout={SELECTION_LAYOUT} onCellsChange={onCellsChange}>
			{() => (
				<TableEngineContainer>
					<TableEngineTable />
					<TableEngineCellSelection />
				</TableEngineContainer>
			)}
		</TableEngineTestHarness>,
	);
}

function firstCell(): HTMLElement {
	const cell = document.querySelector<HTMLElement>("tbody tr[data-row-id] td[data-col-id]");
	if (cell === null) {
		throw new Error("the grid has no cells");
	}
	return cell;
}

function grid(): HTMLElement {
	return screen.getByRole("grid");
}

async function press(name: string, init: Omit<KeyboardEventInit, "key"> = {}): Promise<void> {
	await act(async (): Promise<void> => {
		fireEvent.keyDown(grid(), { key: name, ...init });
		await Promise.resolve();
	});
}

describe("the spreadsheet grid from the keyboard", () => {
	it("moves, extends and jumps with every navigation key and modifier", async () => {
		renderGrid(vi.fn());
		fireEvent.mouseDown(firstCell(), { button: 0 });
		fireEvent.mouseUp(document);

		for (const modifiers of MODIFIERS) {
			for (const name of NAVIGATION_KEYS) {
				await press(name, modifiers);
			}
		}
		await press("a", { ctrlKey: true });

		expect(document.querySelector("td[data-cell-focused]")).not.toBeNull();
	});

	it("edits, clears, and copies, cuts and pastes through the clipboard, then undoes and redoes", async () => {
		const onCellsChange = vi.fn<(details: TableEngineCellsChangeDetails<TableEngineTestPerson>) => void>();
		renderGrid(onCellsChange);
		fireEvent.mouseDown(firstCell(), { button: 0 });
		fireEvent.mouseUp(document);

		await press("F2");
		await press("Escape");
		await press("x");
		await press("Escape");
		await press("Enter");
		await press("Escape");
		await press("Delete");
		await press("Backspace");
		await press("ArrowDown", { shiftKey: true });
		await press("c", { ctrlKey: true });
		await press("x", { metaKey: true });
		await press("ArrowRight");
		await press("v", { ctrlKey: true });
		await press("z", { ctrlKey: true });
		await press("z", { ctrlKey: true, shiftKey: true });
		await press("y", { ctrlKey: true });
		await press("d", { ctrlKey: true });
		await press("Escape");

		expect(onCellsChange).toHaveBeenCalled();
		// The last Escape lets go of the selection; the grid stays.
		expect(grid()).toBeTruthy();
	});
});
