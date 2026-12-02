// @vitest-environment jsdom
// The virtual table once it has scrolled. A vertical offset mounts a leading spacer above the window; a horizontal
// offset windows the header row with a column spacer on each side, and a column reveal repeated with the same request
// (the column list rebuilt) does not scroll again. Two end-pinned columns keep their placeholders with the divider on
// the first only; resizable columns without end pins put the fill cell last in a spacer row; a consumer's scroll
// element getter is used; a striped or borderless layout separates the header with a spacer row; and with every
// column pinned there is no column window at all.
import { act, cleanup, render } from "@testing-library/react";
import type { Rect, Virtualizer } from "@tanstack/react-virtual";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TableEngineTableVirtual, type TableEngineTableVirtualizerOptions } from "../table-engine-table-virtual";
import {
	TABLE_ENGINE_TEST_COLUMNS,
	TableEngineResizeObserverStub,
	TableEngineTestHarness,
	type TableEngineTestPerson,
	type TableEngineTestTableOptions,
} from "../testing/table-engine-test-harness";

const ROW_PX = 40;
const VIEWPORT_PX = 200;
/** Narrower than the 200px Email column (the test columns are 160 / 200 / 80 / 120px wide). */
const VIEWPORT_WIDTH_PX = 100;
const MANY_ROWS = 120;
/** Far enough down that rows above the window collapse into a spacer. */
const SCROLLED_TOP_PX = 2000;
/** Past Name, inside Email: the window is Email alone, with a column on each side outside it. */
const SCROLLED_LEFT_PX = 170;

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
	callback({ width: VIEWPORT_WIDTH_PX, height: VIEWPORT_PX });
}

function estimateRow(): number {
	return ROW_PX;
}

const FIXED_VIRTUALIZER: TableEngineTableVirtualizerOptions = { observeElementRect: observeFixedRect, estimateSize: estimateRow, overscan: 0 };

beforeEach((): void => {
	vi.stubGlobal("ResizeObserver", TableEngineResizeObserverStub);
	Element.prototype.scrollTo = vi.fn();
	Element.prototype.scrollIntoView = vi.fn();
	// The column virtualizer measures its viewport through clientWidth / clientHeight.
	vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(VIEWPORT_WIDTH_PX);
	vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(VIEWPORT_PX);
});

afterEach((): void => {
	cleanup();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

/** Scrolls the viewport to the given offsets, the way a user's wheel would. */
function scrollViewport(viewport: HTMLElement, top: number, left: number): void {
	Object.defineProperty(viewport, "scrollTop", { configurable: true, value: top });
	Object.defineProperty(viewport, "scrollLeft", { configurable: true, value: left });
	act((): void => {
		viewport.dispatchEvent(new Event("scroll"));
	});
}

function viewportOf(ref: React.RefObject<HTMLDivElement | null>): HTMLDivElement {
	if (ref.current === null) {
		throw new Error("no viewport");
	}
	return ref.current;
}

describe("a scrolled virtual table", () => {
	it("mounts a leading spacer and windows the header with a spacer on each side", (): void => {
		const ref = React.createRef<HTMLDivElement>();
		render(
			<TableEngineTestHarness data={PEOPLE}>
				<TableEngineTableVirtual ref={ref} height={VIEWPORT_PX} virtualizerOptions={FIXED_VIRTUALIZER} columnVirtualizerOptions={{ enabled: true, overscan: 0 }} />
			</TableEngineTestHarness>,
		);

		scrollViewport(viewportOf(ref), SCROLLED_TOP_PX, SCROLLED_LEFT_PX);

		expect(document.querySelector('th[data-col-spacer="start"]')).not.toBeNull();
		expect(document.querySelector('th[data-col-spacer="end"]')).not.toBeNull();
		expect(document.querySelector("tbody > tr[aria-hidden]")).not.toBeNull();
		expect(document.querySelector('tbody tr[data-index="0"]')).toBeNull();
	});

	it("does not scroll a column again for the same request once the column list is rebuilt", (): void => {
		const scrollTo = vi.fn();
		Element.prototype.scrollTo = scrollTo;
		function Columns({ columns }: { readonly columns: typeof TABLE_ENGINE_TEST_COLUMNS }): React.JSX.Element {
			return (
				<TableEngineTestHarness data={PEOPLE} columns={columns}>
					<TableEngineTableVirtual height={VIEWPORT_PX} virtualizerOptions={FIXED_VIRTUALIZER} columnVirtualizerOptions={{ enabled: true }} scrollToColumnIndex={2} />
				</TableEngineTestHarness>
			);
		}
		const { rerender } = render(<Columns columns={TABLE_ENGINE_TEST_COLUMNS} />);
		const calls = scrollTo.mock.calls.length;

		rerender(<Columns columns={[...TABLE_ENGINE_TEST_COLUMNS]} />);

		expect(scrollTo.mock.calls.length).toBe(calls);
	});
});

describe("utility rows around pinned and resizable columns", () => {
	it("keeps both end-pinned placeholders, with the divider on the first only", (): void => {
		const endPinned: TableEngineTestTableOptions = { initialState: { columnPinning: { start: [], end: ["age", "role"] } } };
		render(
			<TableEngineTestHarness data={PEOPLE} tableOptions={endPinned} tableLayout={{ columnsPinnable: true }}>
				<TableEngineTableVirtual height={VIEWPORT_PX} virtualizerOptions={FIXED_VIRTUALIZER} />
			</TableEngineTestHarness>,
		);

		const placeholders = Array.from(document.querySelectorAll<HTMLElement>('td[aria-hidden="true"][data-pinned="end"]'));
		expect(placeholders.some((cell: HTMLElement): boolean => cell.dataset.lastCol === "end")).toBe(true);
		expect(placeholders.some((cell: HTMLElement): boolean => cell.dataset.lastCol === undefined)).toBe(true);
	});

	it("puts the fill cell last in a spacer row when no column is pinned to the end", (): void => {
		render(
			<TableEngineTestHarness data={PEOPLE} tableLayout={{ columnsResizable: true }}>
				<TableEngineTableVirtual height={VIEWPORT_PX} virtualizerOptions={FIXED_VIRTUALIZER} />
			</TableEngineTestHarness>,
		);

		const spacer = document.querySelector<HTMLElement>("tbody > tr[aria-hidden]");
		expect(spacer?.lastElementChild?.getAttribute("colspan")).toBeNull();
		expect(spacer?.children.length).toBeGreaterThan(1);
	});

	it("draws no column window when every column is pinned", (): void => {
		const allPinned: TableEngineTestTableOptions = { initialState: { columnPinning: { start: ["name", "email"], end: ["age", "role"] } } };
		render(
			<TableEngineTestHarness data={PEOPLE} tableOptions={allPinned} tableLayout={{ columnsPinnable: true }}>
				<TableEngineTableVirtual height={VIEWPORT_PX} virtualizerOptions={FIXED_VIRTUALIZER} columnVirtualizerOptions={{ enabled: true }} />
			</TableEngineTestHarness>,
		);

		expect(document.querySelector("th[data-col-spacer]")).toBeNull();
	});
});

describe("a far-row reveal while the body is frozen", () => {
	it("keeps a first-paint reveal pending while a column resize holds the body still", (): void => {
		// The window is empty on the first commit, so the reveal waits for the virtualizer; the frozen body then never
		// mounts the row it asked for.
		const resizing: TableEngineTestTableOptions = {
			initialState: {
				columnResizing: { startOffset: null, startSize: null, deltaOffset: null, deltaPercentage: null, isResizingColumn: "name", columnSizingStart: [] },
			},
		};
		render(
			<TableEngineTestHarness data={PEOPLE} tableOptions={resizing}>
				<TableEngineTableVirtual height={VIEWPORT_PX} virtualizerOptions={FIXED_VIRTUALIZER} scrollToRowIndex={1} />
			</TableEngineTestHarness>,
		);

		expect(document.querySelector('tbody tr[data-index="1"]')).toBeNull();
	});
});

describe("scroll element and header spacing", () => {
	it("scrolls the element a consumer's getter returns", (): void => {
		const getScrollElement = vi.fn((elements: { readonly scrollElement: HTMLElement | null }): HTMLElement | null => elements.scrollElement);
		render(
			<TableEngineTestHarness data={PEOPLE}>
				<TableEngineTableVirtual height={VIEWPORT_PX} virtualizerOptions={{ ...FIXED_VIRTUALIZER, getScrollElement }} />
			</TableEngineTestHarness>,
		);

		expect(getScrollElement).toHaveBeenCalled();
	});

	it("separates the header from a striped body with a spacer row", (): void => {
		render(
			<TableEngineTestHarness data={PEOPLE} tableLayout={{ stripped: true }}>
				<TableEngineTableVirtual height={VIEWPORT_PX} virtualizerOptions={FIXED_VIRTUALIZER} />
			</TableEngineTestHarness>,
		);

		expect(document.querySelector('thead + tbody[data-slot="table-engine-table-body-spacer"]')).not.toBeNull();
	});
});
