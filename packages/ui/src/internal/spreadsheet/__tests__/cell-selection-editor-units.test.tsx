// @vitest-environment jsdom
// The editor's pieces on their own: finding the body viewport, measuring the editor box over the focused cell, the
// overlay when there is no cell to cover, no body to watch, or a second finish chasing the first, and the validate and
// commit builders for a row that is gone, a parser, and a value the parser refuses.
import type { ColumnDef } from "@tanstack/react-table";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
	TableEngineCellEditorOverlay,
	buildTableEngineEditDetails,
	findTableEngineBodyViewport,
	measureTableEngineCellEditorStyle,
	validateTableEngineEdit,
} from "../cell-selection-editor";
import { DEFAULT_LINE_HEIGHT_PX, type TableEngineEditorAdvance, type TableEngineEditorSession } from "../cell-selection-model";
import { TableEngineContainer, type TableEngineFeatures, type TableEngineTableInstance } from "../../table-engine/table-engine";
import { TableEngineTable } from "../../table-engine/table-engine-table";
import { TableEngineResizeObserverStub, TableEngineTestHarness, type TableEngineTestPerson } from "../../table-engine/testing/table-engine-test-harness";

type OnCommit = (raw: string, advance: TableEngineEditorAdvance, refocus: boolean) => void;

const NOT_A_NUMBER = "not a number";
const MIN_AGE = 18;

/** Ages parse to numbers; text that is not a number is refused. Ages under 18 fail validation. */
const COLUMNS: ColumnDef<TableEngineFeatures, TableEngineTestPerson>[] = [
	{ accessorKey: "name", header: "Name", meta: { cellEdit: { control: "text" } } },
	{
		accessorKey: "age",
		header: "Age",
		meta: {
			cellEdit: {
				control: "text",
				parse: (raw: string): number | undefined => {
					const parsed = Number.parseInt(raw, 10);
					return Number.isNaN(parsed) ? undefined : parsed;
				},
				validate: (value: number): string | undefined => (value < MIN_AGE ? "Too young" : undefined),
			},
		},
	},
];

function session(overrides: Partial<TableEngineEditorSession> = {}): TableEngineEditorSession {
	return { rowId: "p-1", columnId: "age", control: "text", initialValue: "34", baseline: "34", label: "Age", ...overrides };
}

beforeEach((): void => {
	vi.stubGlobal("ResizeObserver", TableEngineResizeObserverStub);
});

afterEach((): void => {
	cleanup();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

function renderTable(): () => TableEngineTableInstance<TableEngineTestPerson> {
	const tables: TableEngineTableInstance<TableEngineTestPerson>[] = [];
	render(
		<TableEngineTestHarness columns={COLUMNS} tableLayout={{ cellSelection: true }}>
			{(table) => {
				tables.push(table);
				return (
					<TableEngineContainer>
						<TableEngineTable />
					</TableEngineContainer>
				);
			}}
		</TableEngineTestHarness>,
	);
	return (): TableEngineTableInstance<TableEngineTestPerson> => {
		const latest = tables.at(-1);
		if (latest === undefined) {
			throw new Error("grid never rendered");
		}
		return latest;
	};
}

/** A viewport holding one focused cell, inside a body (or straight in a row, with `withBody: false`). */
function viewportWithFocusedCell(withBody = true): HTMLElement {
	const viewport = document.createElement("div");
	const table = document.createElement("table");
	const row = document.createElement("tr");
	const cell = document.createElement("td");
	cell.setAttribute("data-cell-focused", "true");
	row.append(cell);
	if (withBody) {
		const body = document.createElement("tbody");
		body.append(row);
		table.append(body);
	} else {
		table.append(row);
	}
	viewport.append(table);
	document.body.append(viewport);
	return viewport;
}

describe("findTableEngineBodyViewport", () => {
	function viewport(withBody: boolean): HTMLElement {
		const node = document.createElement("div");
		node.setAttribute("data-slot", "table-engine-table-viewport");
		if (withBody) {
			const body = document.createElement("div");
			body.setAttribute("data-slot", "table-engine-table-body");
			node.append(body);
		}
		return node;
	}

	it("has no viewport for an anchor outside any grid", () => {
		expect(findTableEngineBodyViewport(document.createElement("span"))).toBeNull();
	});

	it("prefers the viewport holding the body, then the first one, and finds none in a grid without viewports", () => {
		const root = document.createElement("div");
		root.setAttribute("data-slot", "table-engine");
		const anchor = document.createElement("span");
		root.append(anchor);
		expect(findTableEngineBodyViewport(anchor)).toBeNull();

		const header = viewport(false);
		root.append(header);
		expect(findTableEngineBodyViewport(anchor)).toBe(header);

		const body = viewport(true);
		root.append(body);
		expect(findTableEngineBodyViewport(anchor)).toBe(body);
	});
});

describe("measureTableEngineCellEditorStyle", () => {
	it("measures nothing without a focused cell", () => {
		expect(measureTableEngineCellEditorStyle(document.createElement("div"))).toBeNull();
	});

	it("falls back to a default line height, and leaves an alignment it does not know unset", () => {
		const viewport = viewportWithFocusedCell();
		const cell = viewport.querySelector("td");
		cell?.setAttribute("style", "font-size: 0px; line-height: normal");
		const cellHeight = DEFAULT_LINE_HEIGHT_PX * 3;
		if (cell !== null) {
			vi.spyOn(cell, "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({ height: cellHeight }));
		}
		// A vendor alignment (Safari's `-webkit-center`) is not one the editor can copy.
		const computeStyle = window.getComputedStyle.bind(window);
		vi.spyOn(window, "getComputedStyle").mockImplementation((element: Element): CSSStyleDeclaration => {
			const computed = computeStyle(element);
			Object.defineProperty(computed, "textAlign", { value: "-webkit-center" });
			return computed;
		});

		const style = measureTableEngineCellEditorStyle(viewport);

		expect(style?.textAlign).toBeUndefined();
		// One default line centred in the cell.
		expect(style?.paddingTop).toBe((cellHeight - DEFAULT_LINE_HEIGHT_PX) / 2);
		viewport.remove();
	});
});

/** A validator that finds no problem with any value. */
function acceptAnything(): null {
	return null;
}

describe("TableEngineCellEditorOverlay", () => {
	it("cancels at once and draws nothing when there is no focused cell to cover", () => {
		const onCancel = vi.fn<() => void>();
		const viewport = document.createElement("div");
		document.body.append(viewport);

		render(<TableEngineCellEditorOverlay viewport={viewport} session={session()} enterAdvance onCommit={vi.fn<OnCommit>()} onCancel={onCancel} validate={acceptAnything} />);

		expect(onCancel).toHaveBeenCalled();
		expect(screen.queryByRole("textbox")).toBeNull();
		viewport.remove();
	});

	it("edits a cell drawn without a body, and finishes once even when a blur chases the commit", () => {
		const onCommit = vi.fn<OnCommit>();
		const onCancel = vi.fn<() => void>();
		const viewport = viewportWithFocusedCell(false);

		render(<TableEngineCellEditorOverlay viewport={viewport} session={session()} enterAdvance={false} onCommit={onCommit} onCancel={onCancel} validate={acceptAnything} />);
		const input = screen.getByRole("textbox", { name: "Age" });
		fireEvent.change(input, { target: { value: "40" } });
		fireEvent.keyDown(input, { key: "Enter" });
		act((): void => {
			fireEvent.blur(input);
		});

		expect(onCommit).toHaveBeenCalledOnce();
		expect(onCommit).toHaveBeenCalledWith("40", null, true);
		expect(onCancel).not.toHaveBeenCalled();
		viewport.remove();
	});
});

describe("validateTableEngineEdit / buildTableEngineEditDetails", () => {
	it("validates and commits nothing for a row that is gone", () => {
		const table = renderTable();
		const gone = session({ rowId: "ghost" });

		expect(validateTableEngineEdit(table(), gone, "40")).toBeNull();
		expect(buildTableEngineEditDetails(table(), gone, "40")).toBeNull();
	});

	it("validates the parsed value, and leaves text the parser refuses to the commit, which rejects it", () => {
		const table = renderTable();

		expect(validateTableEngineEdit(table(), session(), "12")).toBe("Too young");
		expect(validateTableEngineEdit(table(), session(), "40")).toBeNull();
		expect(validateTableEngineEdit(table(), session(), NOT_A_NUMBER)).toBeNull();

		expect(buildTableEngineEditDetails(table(), session(), "40")?.changes).toEqual([expect.objectContaining({ rowId: "p-1", columnId: "age", previousValue: 34, value: 40 })]);
		expect(buildTableEngineEditDetails(table(), session(), NOT_A_NUMBER)?.rejected).toEqual([{ rowId: "p-1", columnId: "age", raw: NOT_A_NUMBER, reason: "invalid" }]);
	});
});
