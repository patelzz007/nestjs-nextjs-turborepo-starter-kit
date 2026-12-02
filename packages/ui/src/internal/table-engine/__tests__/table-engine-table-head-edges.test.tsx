// @vitest-environment jsdom
// The header at its edges. A group that cannot resize, over end-pinned leaves in a layout that does not pin, continues
// its leaves' start-edge line. The end-mode resize indicator stays put for a column no header holds; with no viewport
// it measures nothing and sits at the column's own edge; given a viewport without the table it anchors at the drag's
// start offset.
import { cleanup, render } from "@testing-library/react";
import type { ColumnDef } from "@tanstack/react-table";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { TableEngineFeatures } from "../table-engine";
import { TableEngineTable } from "../table-engine-table";
import { TableEngineTableResizeIndicator } from "../table-engine-table-head";
import { TableEngineResizeObserverStub, TableEngineTestHarness, type TableEngineTestPerson, type TableEngineTestTableOptions } from "../testing/table-engine-test-harness";

type Columns = ColumnDef<TableEngineFeatures, TableEngineTestPerson>[];

const START_OFFSET_PX = 120;
const DELTA_PX = 30;

const END_PINNED_GROUP: Columns = [
	{ accessorKey: "name", header: "Name", size: 160 },
	{
		id: "who",
		header: "Who",
		enableResizing: false,
		columns: [
			{ accessorKey: "email", header: "Email", size: 200 },
			{ accessorKey: "role", header: "Role", size: 120 },
		],
	},
];

beforeEach((): void => {
	vi.stubGlobal("ResizeObserver", TableEngineResizeObserverStub);
});

afterEach((): void => {
	cleanup();
	vi.unstubAllGlobals();
});

describe("a non-resizable group over end-pinned leaves", () => {
	it("continues its leaves' start-edge line", (): void => {
		const pinned: TableEngineTestTableOptions = { initialState: { columnPinning: { start: [], end: ["email", "role"] } } };
		render(
			<TableEngineTestHarness columns={END_PINNED_GROUP} tableOptions={pinned} tableLayout={{ columnsResizable: true, columnsPinnable: false }}>
				<TableEngineTable />
			</TableEngineTestHarness>,
		);

		const dividers = Array.from(document.querySelectorAll<HTMLElement>('[data-slot="table-engine-table-head-divider"]'));
		expect(dividers.some((divider: HTMLElement): boolean => divider.classList.contains("start-0"))).toBe(true);
	});
});

interface ResizingState {
	readonly isResizingColumn: string;
	readonly startOffset: number | null;
	readonly deltaOffset: number | null;
}

function resizing({ isResizingColumn, startOffset, deltaOffset }: ResizingState): TableEngineTestTableOptions {
	return { initialState: { columnResizing: { startOffset, startSize: null, deltaOffset, deltaPercentage: null, isResizingColumn, columnSizingStart: [] } } };
}

function renderIndicator(state: ResizingState, viewport: HTMLDivElement | null): HTMLElement | null {
	const viewportNodeRef: React.RefObject<HTMLDivElement | null> = { current: viewport };
	render(
		<TableEngineTestHarness tableOptions={resizing(state)} tableLayout={{ columnsResizable: true, columnsResizeMode: "onEnd" }}>
			<TableEngineTableResizeIndicator viewportNodeRef={viewportNodeRef} />
		</TableEngineTestHarness>,
	);
	return document.querySelector<HTMLElement>('[data-slot="table-engine-table-resize-indicator"]');
}

describe("the end-mode resize indicator", () => {
	it("stays put for a column no header holds", (): void => {
		const indicator = renderIndicator({ isResizingColumn: "ghost", startOffset: null, deltaOffset: DELTA_PX }, null);

		expect(indicator?.style.left).toBe("");
	});

	it("sits at the column's own edge with no viewport to measure", (): void => {
		const indicator = renderIndicator({ isResizingColumn: "name", startOffset: null, deltaOffset: null }, null);

		expect(indicator?.style.left).toMatch(/px$/u);
		expect(indicator?.style.transform).toBe("translateX(0px)");
	});

	it("anchors at the drag's start offset in a viewport without the table", (): void => {
		const viewport = document.createElement("div");
		document.body.append(viewport);
		const indicator = renderIndicator({ isResizingColumn: "name", startOffset: START_OFFSET_PX, deltaOffset: DELTA_PX }, viewport);
		viewport.remove();

		expect(indicator?.style.left).toBe(`${String(START_OFFSET_PX)}px`);
		expect(indicator?.style.transform).toBe(`translateX(${String(DELTA_PX)}px)`);
	});
});
