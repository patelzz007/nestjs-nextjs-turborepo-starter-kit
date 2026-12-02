// The grid's keyboard helpers on their own: where a jump lands, arrows in right-to-left layouts, which element
// scrolls, which targets keep their own keys, and the chord letters.
import { describe, expect, it, vi } from "vitest";

import {
	PAGE_JUMP_FALLBACK_ROWS,
	findTableEngineCellElement,
	findTableEngineFocusTarget,
	findTableEngineScroller,
	focusFirstTableEngineControl,
	getTableEngineAppendedRows,
	getTableEnginePageJumpSize,
	onNextTableEngineFrame,
	pointTableEngineActiveDescendant,
	retryTableEngineAttempt,
	isChord,
	isSameTableEngineCellPlace,
	isTableEngineEditableTarget,
	isTableEngineInteractiveKeyTarget,
	mirrorTableEngineDirection,
	readTableEngineAttribute,
	readTableEngineCellPlace,
	resolveTableEngineJumpRowIndex,
} from "../cell-selection-model";

/** A body with two rendered rows, `a` and `b`, each with a name and an email cell. */
function bodyViewport(): HTMLElement {
	const viewport = document.createElement("div");
	const table = document.createElement("table");
	const body = document.createElement("tbody");
	for (const id of ["a", "b"]) {
		const row = document.createElement("tr");
		row.setAttribute("data-row-id", id);
		for (const columnId of ["name", "email"]) {
			const cell = document.createElement("td");
			cell.setAttribute("data-col-id", columnId);
			row.append(cell);
		}
		body.append(row);
	}
	table.append(body);
	viewport.append(table);
	return viewport;
}

function rowOf(viewport: HTMLElement, id: string): HTMLElement {
	const row = viewport.querySelector<HTMLElement>(`tr[data-row-id="${id}"]`);
	if (row === null) {
		throw new Error(`no row ${id}`);
	}
	return row;
}

describe("readTableEngineAttribute", () => {
	it("reads an attribute as text, and an absent one as empty", () => {
		const row = rowOf(bodyViewport(), "a");
		expect(readTableEngineAttribute(row, "data-row-id")).toBe("a");
		expect(readTableEngineAttribute(row, "data-col-id")).toBe("");
	});
});

describe("findTableEngineCellElement", () => {
	it("finds a cell by row and column, and none for a column the row does not draw", () => {
		const viewport = bodyViewport();
		expect(findTableEngineCellElement(viewport, "b", "email")?.getAttribute("data-col-id")).toBe("email");
		expect(findTableEngineCellElement(viewport, "b", "missing")).toBeNull();
		expect(findTableEngineCellElement(viewport, "missing", "name")).toBeNull();
	});
});

describe("readTableEngineCellPlace / isSameTableEngineCellPlace", () => {
	it("places a cell by its row and column, and finds none for a row or column that is not rendered", () => {
		const viewport = bodyViewport();
		expect(readTableEngineCellPlace(viewport, "b", "email")).toMatchObject({ rowIndex: 1, columnIndex: 1 });
		expect(readTableEngineCellPlace(viewport, "missing", "name")).toBeNull();
		expect(readTableEngineCellPlace(viewport, "a", "missing")).toBeNull();
	});

	it("sees a cell as moved when its row moves, its column moves, or it is gone", () => {
		const viewport = bodyViewport();
		const before = readTableEngineCellPlace(viewport, "b", "email");
		expect(isSameTableEngineCellPlace(before, readTableEngineCellPlace(viewport, "b", "email"))).toBe(true);

		// Row b moves above row a.
		const body = rowOf(viewport, "a").parentElement;
		body?.prepend(rowOf(viewport, "b"));
		expect(isSameTableEngineCellPlace(before, readTableEngineCellPlace(viewport, "b", "email"))).toBe(false);
		body?.append(rowOf(viewport, "b"));

		// The email column moves before the name column.
		const row = rowOf(viewport, "b");
		const email = row.querySelector('[data-col-id="email"]');
		if (email !== null) {
			row.prepend(email);
		}
		expect(isSameTableEngineCellPlace(before, readTableEngineCellPlace(viewport, "b", "email"))).toBe(false);

		expect(isSameTableEngineCellPlace(before, null)).toBe(false);
		expect(isSameTableEngineCellPlace(null, before)).toBe(false);
	});

	it("sees a cell redrawn as a new element as moved", () => {
		const viewport = bodyViewport();
		const before = readTableEngineCellPlace(viewport, "a", "name");
		const row = rowOf(viewport, "a");
		const fresh = document.createElement("td");
		fresh.setAttribute("data-col-id", "name");
		row.querySelector('[data-col-id="name"]')?.replaceWith(fresh);
		expect(isSameTableEngineCellPlace(before, readTableEngineCellPlace(viewport, "a", "name"))).toBe(false);
	});
});

function sized(element: HTMLElement, scrollHeight: number, clientHeight: number): HTMLElement {
	Object.defineProperty(element, "scrollHeight", { value: scrollHeight });
	Object.defineProperty(element, "clientHeight", { value: clientHeight });
	return element;
}

describe("resolveTableEngineJumpRowIndex", () => {
	it("lands on the first, the last or the same row, or moves by a delta clamped to the grid", () => {
		expect(resolveTableEngineJumpRowIndex("first", 5, 10)).toBe(0);
		expect(resolveTableEngineJumpRowIndex("last", 5, 10)).toBe(9);
		expect(resolveTableEngineJumpRowIndex("same", 5, 10)).toBe(5);
		expect(resolveTableEngineJumpRowIndex({ delta: 3 }, 5, 10)).toBe(8);
		expect(resolveTableEngineJumpRowIndex({ delta: 30 }, 5, 10)).toBe(9);
		expect(resolveTableEngineJumpRowIndex({ delta: -30 }, 5, 10)).toBe(0);
	});
});

describe("mirrorTableEngineDirection", () => {
	it("swaps left and right in a right-to-left grid, and leaves up and down alone", () => {
		expect(mirrorTableEngineDirection("left", true)).toBe("right");
		expect(mirrorTableEngineDirection("right", true)).toBe("left");
		expect(mirrorTableEngineDirection("up", true)).toBe("up");
		expect(mirrorTableEngineDirection("down", true)).toBe("down");
		expect(mirrorTableEngineDirection("left", false)).toBe("left");
	});
});

describe("findTableEngineScroller", () => {
	it("climbs to the nearest ancestor that scrolls vertically, or none", () => {
		const outer = sized(document.createElement("div"), 900, 300);
		const viewport = sized(document.createElement("div"), 300, 300);
		outer.append(viewport);
		expect(findTableEngineScroller(viewport)).toBe(outer);

		const alone = sized(document.createElement("div"), 300, 300);
		expect(findTableEngineScroller(alone)).toBeNull();
	});
});

describe("key targets", () => {
	it("leaves editors and in-cell widgets their own keys, and buttons and links too for navigation", () => {
		const input = document.createElement("input");
		const button = document.createElement("button");
		const cell = document.createElement("td");
		expect(isTableEngineEditableTarget(input)).toBe(true);
		expect(isTableEngineEditableTarget(button)).toBe(false);
		expect(isTableEngineInteractiveKeyTarget(button)).toBe(true);
		expect(isTableEngineInteractiveKeyTarget(cell)).toBe(false);
		expect(isTableEngineEditableTarget(null)).toBe(false);
	});

	it("reads a chord by its letter or by its physical key", () => {
		expect(isChord(new KeyboardEvent("keydown", { key: "C" }), "c")).toBe(true);
		expect(isChord(new KeyboardEvent("keydown", { key: "ç", code: "KeyC" }), "c")).toBe(true);
		expect(isChord(new KeyboardEvent("keydown", { key: "v", code: "KeyV" }), "c")).toBe(false);
	});
});

describe("findTableEngineFocusTarget", () => {
	it("focuses the grid's table, or the viewport itself where no grid table is drawn", () => {
		const viewport = bodyViewport();
		expect(findTableEngineFocusTarget(viewport)).toBe(viewport);

		const table = viewport.querySelector("table");
		table?.setAttribute("data-slot", "table-engine-table");
		expect(findTableEngineFocusTarget(viewport)).toBe(table);
	});
});

describe("pointTableEngineActiveDescendant", () => {
	it("points at a cell with an id, and clears the pointer for a cell without one or for no cell", () => {
		const target = document.createElement("table");
		const cell = document.createElement("td");
		cell.id = "cell-a-name";

		pointTableEngineActiveDescendant(target, cell);
		expect(target.getAttribute("aria-activedescendant")).toBe("cell-a-name");

		pointTableEngineActiveDescendant(target, document.createElement("td"));
		expect(target.hasAttribute("aria-activedescendant")).toBe(false);

		target.setAttribute("aria-activedescendant", "stale");
		pointTableEngineActiveDescendant(target, null);
		expect(target.hasAttribute("aria-activedescendant")).toBe(false);
	});
});

describe("retryTableEngineAttempt", () => {
	it("stops at the first attempt that is done", () => {
		const track = vi.fn<(timer: ReturnType<typeof setTimeout>) => void>();
		const attempt = vi.fn<() => boolean>(() => true);
		retryTableEngineAttempt(attempt, 3, 10, track);
		expect(attempt).toHaveBeenCalledOnce();
		expect(track).not.toHaveBeenCalled();
	});

	it("retries on a timer until an attempt is done, and gives up after the last retry", () => {
		vi.useFakeTimers();
		const track = vi.fn<(timer: ReturnType<typeof setTimeout>) => void>();
		let tries = 0;
		retryTableEngineAttempt(
			(): boolean => {
				tries += 1;
				return tries === 2;
			},
			3,
			10,
			track,
		);
		vi.advanceTimersByTime(100);
		expect(tries).toBe(2);
		expect(track).toHaveBeenCalledOnce();

		const never = vi.fn<() => boolean>(() => false);
		retryTableEngineAttempt(never, 2, 10, track);
		vi.advanceTimersByTime(100);
		// The first run and two retries.
		expect(never).toHaveBeenCalledTimes(3);
		vi.useRealTimers();
	});
});

describe("getTableEnginePageJumpSize", () => {
	function measured(viewport: HTMLElement, rowHeight: number, clientHeight: number, scrollHeight: number): void {
		Object.defineProperty(viewport, "clientHeight", { configurable: true, value: clientHeight });
		Object.defineProperty(viewport, "scrollHeight", { configurable: true, value: scrollHeight });
		vi.spyOn(rowOf(viewport, "a"), "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({ height: rowHeight }));
	}

	it("falls back to a fixed count where nothing is measured, or no row is drawn", () => {
		expect(getTableEnginePageJumpSize(bodyViewport())).toBe(PAGE_JUMP_FALLBACK_ROWS);
		expect(getTableEnginePageJumpSize(document.createElement("div"))).toBe(PAGE_JUMP_FALLBACK_ROWS);
	});

	it("pages by the rows that fit, less one row of overlap, and at least one row", () => {
		const scrolling = bodyViewport();
		measured(scrolling, 20, 200, 1000);
		expect(getTableEnginePageJumpSize(scrolling)).toBe(9);

		// A viewport that does not scroll measures its own height.
		const still = bodyViewport();
		measured(still, 20, 100, 100);
		expect(getTableEnginePageJumpSize(still)).toBe(4);

		const tall = bodyViewport();
		measured(tall, 300, 200, 1000);
		expect(getTableEnginePageJumpSize(tall)).toBe(1);
	});

	it("falls back while the scroller has no height yet", () => {
		const viewport = bodyViewport();
		measured(viewport, 20, 0, 1000);
		expect(getTableEnginePageJumpSize(viewport)).toBe(PAGE_JUMP_FALLBACK_ROWS);
	});
});

describe("getTableEngineAppendedRows / focusFirstTableEngineControl", () => {
	function withTrailingRows(): { viewport: HTMLElement; draft: HTMLElement; addRow: HTMLElement } {
		const viewport = bodyViewport();
		const body = rowOf(viewport, "a").parentElement;
		const draft = document.createElement("tr");
		draft.innerHTML = '<td><input aria-label="Draft name" /></td>';
		const spacer = document.createElement("tr");
		spacer.setAttribute("aria-hidden", "true");
		const addRow = document.createElement("tr");
		addRow.innerHTML = '<td><button type="button" disabled>Add</button><span>no control</span></td>';
		body?.append(draft, spacer, addRow);
		return { viewport, draft, addRow };
	}

	it("lists the visible rows after the data rows, in order, and none where the body ends on a data row or is missing", () => {
		const { viewport, draft, addRow } = withTrailingRows();
		expect(getTableEngineAppendedRows(viewport)).toEqual([draft, addRow]);
		expect(getTableEngineAppendedRows(bodyViewport())).toEqual([]);
		expect(getTableEngineAppendedRows(document.createElement("div"))).toEqual([]);
	});

	it("focuses a row's first enabled control, and reports a row with none, no row, or a control that refuses focus", () => {
		const { viewport, draft, addRow } = withTrailingRows();
		document.body.append(viewport);

		expect(focusFirstTableEngineControl(draft)).toBe(true);
		expect(document.activeElement).toBe(draft.querySelector("input"));
		expect(focusFirstTableEngineControl(addRow)).toBe(false);
		expect(focusFirstTableEngineControl(undefined)).toBe(false);

		const refusing = document.createElement("tr");
		refusing.innerHTML = '<td><button type="button">Refuses</button></td>';
		const button = refusing.querySelector("button");
		button?.addEventListener("focus", (): void => {
			button.blur();
		});
		draft.after(refusing);
		expect(focusFirstTableEngineControl(refusing)).toBe(false);
		viewport.remove();
	});
});

describe("onNextTableEngineFrame", () => {
	it("runs at once in a document without a window", () => {
		const callback = vi.fn<() => void>();
		onNextTableEngineFrame(null, bodyViewport(), callback);
		expect(callback).toHaveBeenCalledOnce();
	});

	it("runs on the next frame while the grid is on the page, and not at all once it has left", () => {
		const frames: FrameRequestCallback[] = [];
		const frameSpy = vi.spyOn(window, "requestAnimationFrame").mockImplementation((frame: FrameRequestCallback): number => {
			frames.push(frame);
			return frames.length;
		});
		const viewport = bodyViewport();
		document.body.append(viewport);
		const onPage = vi.fn<() => void>();
		const gone = vi.fn<() => void>();

		onNextTableEngineFrame(window, viewport, onPage);
		expect(onPage).not.toHaveBeenCalled();
		frames.forEach((frame: FrameRequestCallback): void => {
			frame(0);
		});
		expect(onPage).toHaveBeenCalledOnce();

		onNextTableEngineFrame(window, viewport, gone);
		viewport.remove();
		frames.forEach((frame: FrameRequestCallback): void => {
			frame(0);
		});
		expect(gone).not.toHaveBeenCalled();
		frameSpy.mockRestore();
	});
});
