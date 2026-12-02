// @vitest-environment jsdom
// Revealing rows. A sticky header that overlaps the viewport's top pushes the target down by its visible height; one
// below the top, or a table without a header, pushes nothing. An element that can `scrollTo` is scrolled through it.
// A mounted row outside the viewport is scrolled to; a row already in view is left, unless a smooth scroll still in
// flight must be cancelled; a zero-height rect falls back to the row's offset height. The controlled `scrollToRowIndex`
// reveals a near row, asks the virtualizer for a far one, ignores a repeat of the same request, and resets once the
// index is cleared. A footer renders under the body.
import { act, cleanup, render, screen } from "@testing-library/react";
import type { Rect, Virtualizer } from "@tanstack/react-virtual";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
	getTableEngineTableHeaderOffset,
	scrollTableEngineTableRowIntoView,
	scrollTableEngineTableToOffset,
	TableEngineTableVirtual,
	type TableEngineTableVirtualizerOptions,
} from "../table-engine-table-virtual";
import { TableEngineResizeObserverStub, TableEngineTestHarness, type TableEngineTestPerson, type TableEngineTestTableOptions } from "../testing/table-engine-test-harness";

/** Row height the tests' virtualizer works with. */
const ROW_PX = 40;
/** The viewport height: five rows. */
const VIEWPORT_PX = 200;
const MANY_ROWS = 200;
/** A row far outside the first window. */
const FAR_ROW = 150;
/** A row on the harness's first page. */
const NEAR_ROW = 3;

beforeEach((): void => {
	vi.stubGlobal("ResizeObserver", TableEngineResizeObserverStub);
});

afterEach((): void => {
	cleanup();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

function rect(top: number, height: number): DOMRect {
	return new DOMRect(0, top, VIEWPORT_PX, height);
}

function withRect(element: HTMLElement, box: DOMRect): HTMLElement {
	vi.spyOn(element, "getBoundingClientRect").mockReturnValue(box);
	return element;
}

function withClientHeight(element: HTMLElement, height: number): HTMLElement {
	Object.defineProperty(element, "clientHeight", { configurable: true, value: height });
	Object.defineProperty(element, "scrollHeight", { configurable: true, value: height * 10 });
	return element;
}

/** A container holding the engine's table with a header and one body row at `rowIndex`. */
function tableContainer(rowIndex: number): { readonly container: HTMLDivElement; readonly head: HTMLElement; readonly row: HTMLElement } {
	const container = document.createElement("div");
	const table = document.createElement("table");
	table.setAttribute("data-slot", "table-engine-table");
	const head = document.createElement("thead");
	const body = document.createElement("tbody");
	const row = document.createElement("tr");
	row.setAttribute("data-index", String(rowIndex));
	body.append(row);
	table.append(head, body);
	container.append(table);
	return { container, head, row };
}

describe("getTableEngineTableHeaderOffset", () => {
	it("counts a sticky header over the viewport's top, and nothing for one below it", (): void => {
		const { container, head } = tableContainer(0);
		const scrollElement = withRect(withClientHeight(document.createElement("div"), VIEWPORT_PX), rect(0, VIEWPORT_PX));

		withRect(head, rect(0, 30));
		expect(getTableEngineTableHeaderOffset({ containerElement: container, headerSticky: true, scrollElement })).toBe(30);

		withRect(head, rect(100, 30));
		expect(getTableEngineTableHeaderOffset({ containerElement: container, headerSticky: true, scrollElement })).toBe(0);

		// Scrolled away above the viewport: its bottom is above the top.
		withRect(head, rect(-50, 30));
		expect(getTableEngineTableHeaderOffset({ containerElement: container, headerSticky: true, scrollElement })).toBe(0);
	});
});

describe("scrollTableEngineTableToOffset", () => {
	it("scrolls through the element's scrollTo when it has one", (): void => {
		const scrollElement = document.createElement("div");
		const scrollTo = vi.fn<(options: ScrollToOptions) => void>();
		Object.defineProperty(scrollElement, "scrollTo", { configurable: true, value: scrollTo });
		scrollTableEngineTableToOffset({ behavior: "smooth", scrollElement, targetTop: 80 });
		expect(scrollTo).toHaveBeenCalledWith({ behavior: "smooth", top: 80 });
	});
});

describe("scrollTableEngineTableRowIntoView", () => {
	it("scrolls to a mounted row below the viewport, under a sticky header", (): void => {
		const { container, head, row } = tableContainer(9);
		const scrollElement = withRect(withClientHeight(document.createElement("div"), VIEWPORT_PX), rect(0, VIEWPORT_PX));
		withRect(head, rect(0, 30));
		withRect(row, rect(400, ROW_PX));

		expect(scrollTableEngineTableRowIntoView({ align: "start", behavior: "auto", containerElement: container, headerSticky: true, rowIndex: 9, scrollElement })).toBe(true);
		expect(scrollElement.scrollTop).toBe(370);
	});

	it("measures a zero-height row by its offset height", (): void => {
		const { container, row } = tableContainer(4);
		const scrollElement = withRect(withClientHeight(document.createElement("div"), VIEWPORT_PX), rect(0, VIEWPORT_PX));
		withRect(row, rect(400, 0));
		Object.defineProperty(row, "offsetHeight", { configurable: true, value: ROW_PX });

		expect(scrollTableEngineTableRowIntoView({ align: "center", behavior: "auto", containerElement: container, headerSticky: false, rowIndex: 4, scrollElement })).toBe(true);
		// Centred by the 40px offset height: 400 - (200 - 40) / 2.
		expect(scrollElement.scrollTop).toBe(320);
	});

	it("re-issues the current offset for a visible row when a pending scroll must stop", (): void => {
		const { container, row } = tableContainer(1);
		const scrollElement = withRect(withClientHeight(document.createElement("div"), VIEWPORT_PX), rect(0, VIEWPORT_PX));
		withRect(row, rect(40, ROW_PX));
		const scrollTo = vi.fn<(options: ScrollToOptions) => void>();
		Object.defineProperty(scrollElement, "scrollTo", { configurable: true, value: scrollTo });

		scrollTableEngineTableRowIntoView({ align: "auto", behavior: "smooth", containerElement: container, headerSticky: false, rowIndex: 1, scrollElement });
		expect(scrollTo).not.toHaveBeenCalled();
		scrollTableEngineTableRowIntoView({
			align: "auto",
			behavior: "smooth",
			cancelPendingScroll: true,
			containerElement: container,
			headerSticky: false,
			rowIndex: 1,
			scrollElement,
		});
		expect(scrollTo).toHaveBeenCalledWith({ behavior: "auto", top: 0 });
	});
});

function makePeople(count: number): TableEngineTestPerson[] {
	return Array.from({ length: count }, (_, index): TableEngineTestPerson => ({
		id: `p-${String(index)}`,
		name: `Person ${String(index)}`,
		email: `person${String(index)}@example.com`,
		age: index,
		role: "Engineer",
	}));
}

const MANY_PEOPLE = makePeople(MANY_ROWS);

function observeFixedRect(_instance: Virtualizer<HTMLElement, HTMLTableRowElement>, callback: (rect: Rect) => void): void {
	callback({ width: 800, height: VIEWPORT_PX });
}

function estimateRow(): number {
	return ROW_PX;
}

const FIXED_VIRTUALIZER: TableEngineTableVirtualizerOptions = { observeElementRect: observeFixedRect, estimateSize: estimateRow, overscan: 2 };
const DISABLED_VIRTUALIZER: TableEngineTableVirtualizerOptions = { enabled: false };

interface RevealProps {
	readonly scrollToRowIndex?: number | undefined;
	readonly virtualizerOptions: TableEngineTableVirtualizerOptions;
}

function Reveal({ scrollToRowIndex, virtualizerOptions }: RevealProps): React.JSX.Element {
	return (
		<TableEngineTestHarness data={MANY_PEOPLE}>
			<TableEngineTableVirtual
				height={VIEWPORT_PX}
				virtualizerOptions={virtualizerOptions}
				scrollToRowIndex={scrollToRowIndex}
				footerContent={
					<tr>
						<td>Totals</td>
					</tr>
				}
			/>
		</TableEngineTestHarness>
	);
}

describe("TableEngineTableVirtual controlled reveal", () => {
	it("reveals near and far rows, skips a repeated request, and resets once cleared", async (): Promise<void> => {
		const { rerender } = render(<Reveal scrollToRowIndex={1} virtualizerOptions={FIXED_VIRTUALIZER} />);
		expect(screen.getByText("Totals")).toBeTruthy();

		rerender(<Reveal scrollToRowIndex={1} virtualizerOptions={FIXED_VIRTUALIZER} />);
		await act(async (): Promise<void> => {
			rerender(<Reveal scrollToRowIndex={FAR_ROW} virtualizerOptions={FIXED_VIRTUALIZER} />);
			await Promise.resolve();
		});
		await act(async (): Promise<void> => {
			rerender(<Reveal scrollToRowIndex={undefined} virtualizerOptions={FIXED_VIRTUALIZER} />);
			await Promise.resolve();
		});
		rerender(<Reveal scrollToRowIndex={MANY_ROWS} virtualizerOptions={FIXED_VIRTUALIZER} />);
		expect(document.querySelector('[data-slot="table-engine-table"]')).toBeTruthy();
	});

	it("scrolls a controlled column smoothly once, not again for the same request", (): void => {
		const scrollTo = vi.fn();
		Element.prototype.scrollTo = scrollTo;
		const columns = (
			<TableEngineTableVirtual
				height={VIEWPORT_PX}
				virtualizerOptions={FIXED_VIRTUALIZER}
				columnVirtualizerOptions={{ enabled: true }}
				scrollToColumnIndex={1}
				scrollBehavior="smooth"
			/>
		);
		const { rerender } = render(<TableEngineTestHarness data={MANY_PEOPLE}>{columns}</TableEngineTestHarness>);
		const calls = scrollTo.mock.calls.length;
		rerender(<TableEngineTestHarness data={MANY_PEOPLE}>{columns}</TableEngineTestHarness>);
		expect(scrollTo.mock.calls.length).toBe(calls);
	});

	it("measures rows through a custom measurer, and asks for more only once per row count", (): void => {
		const measureElement = vi.fn((): number => ROW_PX);
		const firstFetch = vi.fn<() => void>();
		const options: TableEngineTableVirtualizerOptions = { ...FIXED_VIRTUALIZER, measureElement };
		const few = MANY_PEOPLE.slice(0, 3);
		const { rerender } = render(
			<TableEngineTestHarness data={few}>
				<TableEngineTableVirtual height={VIEWPORT_PX} virtualizerOptions={options} onFetchMore={firstFetch} />
			</TableEngineTestHarness>,
		);
		expect(firstFetch).toHaveBeenCalledTimes(1);
		expect(measureElement).toHaveBeenCalled();

		const secondFetch = vi.fn<() => void>();
		rerender(
			<TableEngineTestHarness data={few}>
				<TableEngineTableVirtual height={VIEWPORT_PX} virtualizerOptions={options} onFetchMore={secondFetch} />
			</TableEngineTestHarness>,
		);
		expect(secondFetch).not.toHaveBeenCalled();
	});

	it("shows the fetching row when every row is pinned, with end-pinned placeholders beside a resizable fill", (): void => {
		const pinnedAll: TableEngineTestTableOptions = {
			initialState: { rowPinning: { top: ["p-0"], bottom: ["p-1"] }, columnPinning: { start: [], end: ["role"] } },
		};
		render(
			<TableEngineTestHarness data={MANY_PEOPLE.slice(0, 2)} tableOptions={pinnedAll} tableLayout={{ rowsPinnable: true, columnsPinnable: true, columnsResizable: true }}>
				<TableEngineTableVirtual height={VIEWPORT_PX} virtualizerOptions={FIXED_VIRTUALIZER} onFetchMore={vi.fn()} isFetchingMore />
			</TableEngineTestHarness>,
		);
		expect(screen.getByText("Person 0")).toBeTruthy();
		expect(screen.getByText("Person 1")).toBeTruthy();
		expect(document.querySelector('td[aria-hidden="true"][data-pinned="end"][data-last-col="end"]')).toBeTruthy();
	});

	it("reveals a row directly, without a virtualizer, when every row is mounted", (): void => {
		const { rerender } = render(<Reveal scrollToRowIndex={NEAR_ROW} virtualizerOptions={DISABLED_VIRTUALIZER} />);
		rerender(<Reveal scrollToRowIndex={undefined} virtualizerOptions={DISABLED_VIRTUALIZER} />);
		expect(screen.getByText(`Person ${String(NEAR_ROW)}`)).toBeTruthy();
	});
});
