// @vitest-environment jsdom
// The virtual table when every row is pinned, and with pinned columns the layout does not let pin. With nothing
// between them, a top row draws no boundary and the first bottom row draws one only when a top row sits above it; an
// all-loaded row counts as something between them. Pinned columns the layout does not make sticky keep plain
// placeholders in the status rows.
import { cleanup, render } from "@testing-library/react";
import type { Rect, Virtualizer } from "@tanstack/react-virtual";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TableEngineTableVirtual, type TableEngineTableVirtualizerOptions } from "../table-engine-table-virtual";
import { TableEngineResizeObserverStub, TableEngineTestHarness, type TableEngineTestPerson, type TableEngineTestTableOptions } from "../testing/table-engine-test-harness";

const ROW_PX = 40;
const VIEWPORT_PX = 200;

const ANA: TableEngineTestPerson = { id: "p-0", name: "Ana", email: "ana@example.com", age: 30, role: "Engineer" };
const BEN: TableEngineTestPerson = { id: "p-1", name: "Ben", email: "ben@example.com", age: 40, role: "Designer" };

function observeFixedRect(_instance: Virtualizer<HTMLElement, HTMLTableRowElement>, callback: (rect: Rect) => void): void {
	callback({ width: 300, height: VIEWPORT_PX });
}

function estimateRow(): number {
	return ROW_PX;
}

const FIXED_VIRTUALIZER: TableEngineTableVirtualizerOptions = { observeElementRect: observeFixedRect, estimateSize: estimateRow, overscan: 1 };

const BOTH_PINNED: TableEngineTestTableOptions = { initialState: { rowPinning: { top: ["p-0"], bottom: ["p-1"] } } };
const BOTTOM_ONLY: TableEngineTestTableOptions = { initialState: { rowPinning: { top: [], bottom: ["p-0"] } } };
const PINNED_COLUMNS: TableEngineTestTableOptions = { initialState: { columnPinning: { start: ["name"], end: ["role"] } } };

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

function boundaries(): (string | null)[] {
	return Array.from(document.querySelectorAll("tbody tr[data-row-id]")).map((row: Element): string | null => row.getAttribute("data-row-pinned-boundary"));
}

describe("TableEngineTableVirtual with every row pinned", () => {
	it("draws a boundary only on the bottom row under a top row", () => {
		render(
			<TableEngineTestHarness data={[ANA, BEN]} tableOptions={BOTH_PINNED} tableLayout={{ rowsPinnable: true }}>
				<TableEngineTableVirtual height={VIEWPORT_PX} virtualizerOptions={FIXED_VIRTUALIZER} />
			</TableEngineTestHarness>,
		);
		expect(boundaries()).toEqual([null, "bottom"]);
	});

	it("draws no boundary on a lone bottom row, and one on a top row above an all-loaded row", () => {
		const { unmount } = render(
			<TableEngineTestHarness data={[ANA]} tableOptions={BOTTOM_ONLY} tableLayout={{ rowsPinnable: true }}>
				<TableEngineTableVirtual height={VIEWPORT_PX} virtualizerOptions={FIXED_VIRTUALIZER} />
			</TableEngineTestHarness>,
		);
		expect(boundaries()).toEqual([null]);
		unmount();

		render(
			<TableEngineTestHarness data={[ANA, BEN]} tableOptions={BOTH_PINNED} tableLayout={{ rowsPinnable: true }}>
				<TableEngineTableVirtual height={VIEWPORT_PX} virtualizerOptions={FIXED_VIRTUALIZER} onFetchMore={vi.fn()} hasMore={false} />
			</TableEngineTestHarness>,
		);
		expect(boundaries()).toEqual(["top", "bottom"]);
	});
});

describe("TableEngineTableVirtual with pinned columns the layout does not pin", () => {
	it("keeps plain placeholders in the all-loaded row", () => {
		render(
			<TableEngineTestHarness data={[ANA, BEN]} tableOptions={PINNED_COLUMNS} tableLayout={{ columnsPinnable: false, columnsResizable: false, cellBorder: false }}>
				<TableEngineTableVirtual height={VIEWPORT_PX} virtualizerOptions={FIXED_VIRTUALIZER} onFetchMore={vi.fn()} hasMore={false} />
			</TableEngineTestHarness>,
		);
		const placeholders = Array.from(document.querySelectorAll<HTMLElement>('td[aria-hidden="true"][data-pinned]'));
		expect(placeholders.length).toBeGreaterThan(0);
		for (const placeholder of placeholders) {
			expect(placeholder.className).toBe("p-0");
			expect(placeholder.getAttribute("style")).toBeNull();
		}
	});
});
