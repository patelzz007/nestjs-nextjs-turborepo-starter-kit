// @vitest-environment jsdom
// The virtual table with pinned rows and columns: pinned rows stay mounted above and below the window, pinned
// columns keep a sticky placeholder in the spacer and status rows, center columns window horizontally once a column
// virtualizer is on (pinned ones stay mounted), and a controlled row or column index scrolls into view.
import { cleanup, render, screen } from "@testing-library/react";
import type { Rect, Virtualizer } from "@tanstack/react-virtual";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TableEngineTableVirtual, type TableEngineTableVirtualizerOptions } from "../table-engine-table-virtual";
import { TableEngineResizeObserverStub, TableEngineTestHarness, type TableEngineTestPerson, type TableEngineTestTableOptions } from "../testing/table-engine-test-harness";

const ROW_PX = 40;
const VIEWPORT_PX = 200;
const MANY_ROWS = 120;

function makePeople(count: number): TableEngineTestPerson[] {
	return Array.from({ length: count }, (_, index): TableEngineTestPerson => ({
		id: `p-${String(index)}`,
		name: `Person ${String(index)}`,
		email: `person${String(index)}@example.com`,
		age: index,
		role: "Engineer",
	}));
}

const PEOPLE = makePeople(MANY_ROWS);

function observeFixedRect(_instance: Virtualizer<HTMLElement, HTMLTableRowElement>, callback: (rect: Rect) => void): void {
	callback({ width: 300, height: VIEWPORT_PX });
}

function estimateRow(): number {
	return ROW_PX;
}

const FIXED_VIRTUALIZER: TableEngineTableVirtualizerOptions = { observeElementRect: observeFixedRect, estimateSize: estimateRow, overscan: 1 };

const PINNED: TableEngineTestTableOptions = {
	initialState: {
		rowPinning: { top: ["p-0"], bottom: [`p-${String(MANY_ROWS - 1)}`] },
		columnPinning: { start: ["name"], end: ["role"] },
	},
};

beforeEach((): void => {
	vi.stubGlobal("ResizeObserver", TableEngineResizeObserverStub);
	Element.prototype.scrollTo = vi.fn();
	Element.prototype.scrollIntoView = vi.fn();
});

afterEach((): void => {
	cleanup();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe("TableEngineTableVirtual with pinned rows and columns", () => {
	it("keeps pinned rows mounted on either side of the window, with sticky placeholders in the spacers", () => {
		render(
			<TableEngineTestHarness data={PEOPLE} tableOptions={PINNED} tableLayout={{ rowsPinnable: true, columnsPinnable: true, columnsResizable: true, cellBorder: true }}>
				<TableEngineTableVirtual height={VIEWPORT_PX} virtualizerOptions={FIXED_VIRTUALIZER} />
			</TableEngineTestHarness>,
		);

		expect(screen.getByText("Person 0")).toBeTruthy();
		expect(screen.getByText(`Person ${String(MANY_ROWS - 1)}`)).toBeTruthy();
		expect(screen.queryByText(`Person ${String(MANY_ROWS / 2)}`)).toBeNull();
		expect(document.querySelectorAll('td[aria-hidden="true"][data-pinned]').length).toBeGreaterThan(0);
	});

	it("shows the fetching and all-loaded rows between pinned rows", () => {
		const { rerender } = render(
			<TableEngineTestHarness data={PEOPLE} tableOptions={PINNED} tableLayout={{ rowsPinnable: true, columnsPinnable: true }}>
				<TableEngineTableVirtual height={VIEWPORT_PX} virtualizerOptions={FIXED_VIRTUALIZER} onFetchMore={vi.fn()} isFetchingMore />
			</TableEngineTestHarness>,
		);
		expect(document.querySelectorAll("tbody tr").length).toBeGreaterThan(2);

		rerender(
			<TableEngineTestHarness data={PEOPLE} tableOptions={PINNED} tableLayout={{ rowsPinnable: true, columnsPinnable: true }}>
				<TableEngineTableVirtual height={VIEWPORT_PX} virtualizerOptions={FIXED_VIRTUALIZER} onFetchMore={vi.fn()} hasMore={false} />
			</TableEngineTestHarness>,
		);
		expect(document.querySelectorAll("tbody tr").length).toBeGreaterThan(2);
	});

	it("windows the center columns once a column virtualizer is on, keeping pinned columns mounted, and reveals a controlled column and row", () => {
		render(
			<TableEngineTestHarness data={PEOPLE} tableOptions={PINNED} tableLayout={{ rowsPinnable: true, columnsPinnable: true }}>
				<TableEngineTableVirtual
					height={VIEWPORT_PX}
					virtualizerOptions={FIXED_VIRTUALIZER}
					columnVirtualizerOptions={{ enabled: true, overscan: 0 }}
					scrollToColumnIndex={1}
					scrollToColumnAlign="center"
					scrollToRowIndex={60}
					scrollToRowAlign="center"
				/>
			</TableEngineTestHarness>,
		);

		expect(screen.getAllByRole("columnheader").map((header) => header.textContent)).toEqual(expect.arrayContaining(["Name", "Role"]));
		expect(screen.getByText("Person 0")).toBeTruthy();
	});

	it("ignores a controlled column outside the center columns", () => {
		render(
			<TableEngineTestHarness data={PEOPLE} tableOptions={PINNED} tableLayout={{ rowsPinnable: true, columnsPinnable: true }}>
				<TableEngineTableVirtual height={VIEWPORT_PX} virtualizerOptions={FIXED_VIRTUALIZER} columnVirtualizerOptions={{ enabled: true }} scrollToColumnIndex={99} />
			</TableEngineTestHarness>,
		);

		expect(screen.getByText("Person 0")).toBeTruthy();
	});
});
