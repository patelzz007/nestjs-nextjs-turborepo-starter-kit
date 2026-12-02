// @vitest-environment jsdom
import { LIST_SLOT_INDEX } from "@workspace/shared";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
	cancelActiveFilterDrags,
	FILTER_DND_ACTIVATION,
	isFilterDropNoop,
	resolveFilterDrop,
	useFilterRowDrag,
	type FilterDropBox,
	type FilterDropDetails,
} from "../filters-dnd";

function box(top: number, bottom: number, parentId: string, index: number, depth: number): FilterDropBox {
	return { top, bottom, left: 0, right: 100, parentId, index, depth };
}

const ROWS: readonly FilterDropBox[] = [box(0, 20, "root", 0, 0), box(26, 46, "root", 1, 0), box(30, 40, "g1", 0, 1)];
const ZONE: readonly FilterDropBox[] = [box(100, 120, "root", 2, 0)];

afterEach((): void => {
	cleanup();
	cancelActiveFilterDrags();
});

describe("resolveFilterDrop", () => {
	it("prefers zones, then the deepest row, by midpoint", (): void => {
		expect(resolveFilterDrop(ZONE, ROWS, 10, 110)).toEqual({ target: ZONE[LIST_SLOT_INDEX.first], edge: null });
		expect(resolveFilterDrop(ZONE, ROWS, 10, 5)).toEqual({ target: { ...box(0, 20, "root", 0, 0) }, edge: "before" });
		expect(resolveFilterDrop(ZONE, ROWS, 10, 15)?.target.index).toBe(1);
		expect(resolveFilterDrop(ZONE, ROWS, 10, 36)?.target.parentId).toBe("g1");
	});

	it("tiles the seam between rows and misses empty space", (): void => {
		expect(resolveFilterDrop([], ROWS, 10, 23)?.edge).toBe("after");
		expect(resolveFilterDrop([], ROWS, 10, 23, 0)).toBeNull();
		expect(resolveFilterDrop([], ROWS, 500, 5)).toBeNull();
	});
});

describe("isFilterDropNoop", () => {
	it("treats a drop on either side of the origin as a no-op unless copying", (): void => {
		const origin = { parentId: "root", index: 1 };
		const here = { target: box(0, 1, "root", 1, 0), edge: null };
		const after = { target: box(0, 1, "root", 2, 0), edge: null };
		const elsewhere = { target: box(0, 1, "g1", 1, 0), edge: null };
		expect(isFilterDropNoop(here, origin, false)).toBe(true);
		expect(isFilterDropNoop(after, origin, false)).toBe(true);
		expect(isFilterDropNoop(here, origin, true)).toBe(false);
		expect(isFilterDropNoop(elsewhere, origin, false)).toBe(false);
		expect(isFilterDropNoop(null, origin, false)).toBe(false);
	});
});

interface HarnessProps {
	readonly onDrop: (nodeId: string, details: FilterDropDetails) => void;
}

function rect(top: number, height: number): DOMRect {
	return DOMRect.fromRect({ x: 0, y: top, width: 200, height });
}

function DragHarness({ onDrop }: HarnessProps): React.JSX.Element {
	const rootRef = React.useRef<HTMLDivElement | null>(null);
	const getRoot = React.useCallback((): HTMLDivElement | null => rootRef.current, []);
	const drag = useFilterRowDrag({ root: getRoot, onDrop });
	const first = drag("a");
	return (
		<div ref={rootRef}>
			<div data-slot="filter-row" data-node-id="a" data-parent-id="root" data-index="0">
				<button type="button" onPointerDown={first.onPointerDown}>
					grip
				</button>
			</div>
			<div data-slot="filter-row" data-node-id="b" data-parent-id="root" data-index="1">
				b
			</div>
		</div>
	);
}

describe("useFilterRowDrag", () => {
	it("moves a row past its neighbour and reports the drop", (): void => {
		const onDrop = vi.fn<(nodeId: string, details: FilterDropDetails) => void>();
		render(<DragHarness onDrop={onDrop} />);
		const [rowA, rowB] = Array.from(document.querySelectorAll<HTMLElement>('[data-slot="filter-row"]'));
		if (rowA === undefined || rowB === undefined) {
			throw new Error("rows missing");
		}
		vi.spyOn(rowA, "getBoundingClientRect").mockReturnValue(rect(0, 20));
		vi.spyOn(rowB, "getBoundingClientRect").mockReturnValue(rect(30, 20));
		const grip = screen.getByRole("button", { name: "grip" });
		act((): void => {
			fireEvent.pointerDown(grip, { pointerId: 1, button: 0, clientX: 10, clientY: 10, pointerType: "mouse" });
			window.dispatchEvent(new PointerEvent("pointermove", { pointerId: 1, clientX: 10, clientY: 45 }));
		});
		expect(rowA.dataset.dragging).toBe("");
		expect(rowB.dataset.dropEdge).toBe("after");
		expect(document.querySelector('[data-slot="filters-drag-carry"]')).not.toBeNull();
		act((): void => {
			window.dispatchEvent(new PointerEvent("pointerup", { pointerId: 1, clientX: 10, clientY: 45 }));
		});
		expect(onDrop).toHaveBeenCalledWith("a", { parentId: "root", index: 2, copy: false });
		expect(document.querySelector('[data-slot="filters-drag-carry"]')).toBeNull();
		expect(rowA.dataset.dragging).toBeUndefined();
	});

	it("stays a click below the travel threshold and cancels on Escape", (): void => {
		const onDrop = vi.fn<(nodeId: string, details: FilterDropDetails) => void>();
		render(<DragHarness onDrop={onDrop} />);
		const grip = screen.getByRole("button", { name: "grip" });
		act((): void => {
			fireEvent.pointerDown(grip, { pointerId: 1, button: 0, clientX: 10, clientY: 10, pointerType: "mouse" });
			window.dispatchEvent(new PointerEvent("pointermove", { pointerId: 1, clientX: 11, clientY: 11 }));
			window.dispatchEvent(new PointerEvent("pointerup", { pointerId: 1, clientX: 11, clientY: 11 }));
		});
		expect(onDrop).not.toHaveBeenCalled();
		act((): void => {
			fireEvent.pointerDown(grip, { pointerId: 2, button: 0, clientX: 10, clientY: 10, pointerType: "mouse" });
			window.dispatchEvent(new PointerEvent("pointermove", { pointerId: 2, clientX: 10, clientY: 60 }));
			window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
			window.dispatchEvent(new PointerEvent("pointerup", { pointerId: 2, clientX: 10, clientY: 60 }));
		});
		expect(onDrop).not.toHaveBeenCalled();
		expect(document.querySelector('[data-slot="filters-drag-carry"]')).toBeNull();
	});
});

/** The grip, rows A and B laid out 20px tall at 0 and 30, and their scroller 100px tall from the top. */
function layOutRows(): { readonly grip: HTMLElement; readonly rowA: HTMLElement; readonly rowB: HTMLElement } {
	const [rowA, rowB] = Array.from(document.querySelectorAll<HTMLElement>('[data-slot="filter-row"]'));
	if (rowA === undefined || rowB === undefined) {
		throw new Error("rows missing");
	}
	vi.spyOn(rowA, "getBoundingClientRect").mockReturnValue(rect(0, 20));
	vi.spyOn(rowB, "getBoundingClientRect").mockReturnValue(rect(30, 20));
	return { grip: screen.getByRole("button", { name: "grip" }), rowA, rowB };
}

function pointer(type: string, pointerId: number, clientY: number, init: PointerEventInit = {}): void {
	window.dispatchEvent(new PointerEvent(type, { pointerId, clientX: 10, clientY, ...init }));
}

function press(grip: HTMLElement, pointerId: number, pointerType = "mouse"): void {
	fireEvent.pointerDown(grip, { pointerId, button: 0, clientX: 10, clientY: 10, pointerType });
}

/** The harness inside a 100px scroller holding 400px of rows, so a drag near its edges scrolls it. */
function ScrollingHarness({ onDrop }: HarnessProps): React.JSX.Element {
	const setScroller = React.useCallback((element: HTMLDivElement | null): void => {
		if (element === null) {
			return;
		}
		Object.defineProperty(element, "scrollHeight", { configurable: true, value: 400 });
		Object.defineProperty(element, "clientHeight", { configurable: true, value: 100 });
		element.getBoundingClientRect = (): DOMRect => rect(0, 100);
	}, []);
	return (
		<div ref={setScroller} style={{ overflowY: "auto" }}>
			<DragHarness onDrop={onDrop} />
		</div>
	);
}

describe("useFilterRowDrag gestures", () => {
	afterEach((): void => {
		cancelActiveFilterDrags();
		vi.useRealTimers();
		vi.restoreAllMocks();
	});

	it("copies with Alt held, moves again once Alt is let go, and treats a drop back where it started as nothing", (): void => {
		const onDrop = vi.fn<(nodeId: string, details: FilterDropDetails) => void>();
		render(<DragHarness onDrop={onDrop} />);
		const { grip, rowA } = layOutRows();

		act((): void => {
			press(grip, 1);
			pointer("pointermove", 1, 45, { altKey: true });
		});
		expect(document.body.style.cursor).toBe("copy");
		act((): void => {
			window.dispatchEvent(new KeyboardEvent("keyup", { key: "Alt" }));
			window.dispatchEvent(new KeyboardEvent("keydown", { key: "Alt" }));
			pointer("pointerup", 1, 45, { altKey: true });
		});
		expect(onDrop).toHaveBeenCalledWith("a", expect.objectContaining({ copy: true }));

		// Back over its own row: a move there is no move at all.
		onDrop.mockClear();
		act((): void => {
			press(grip, 2);
			pointer("pointermove", 2, 5);
		});
		expect(rowA.dataset.dropNoop).toBe("");
		act((): void => {
			pointer("pointerup", 2, 5);
		});
		expect(onDrop).not.toHaveBeenCalled();
	});

	it("ignores another pointer, swallows the click that trails a drag, and lets a cancel or a lost window end it", (): void => {
		const onDrop = vi.fn<(nodeId: string, details: FilterDropDetails) => void>();
		render(<DragHarness onDrop={onDrop} />);
		const { grip } = layOutRows();

		act((): void => {
			press(grip, 1);
			pointer("pointermove", 1, 45);
			pointer("pointermove", 9, 200);
			pointer("pointerup", 9, 200);
			pointer("pointerup", 1, 45);
		});
		expect(onDrop).toHaveBeenCalledTimes(1);
		const trailing = new MouseEvent("click", { bubbles: true, cancelable: true });
		act((): void => {
			grip.dispatchEvent(trailing);
		});
		expect(trailing.defaultPrevented).toBe(true);

		act((): void => {
			press(grip, 2);
			pointer("pointermove", 2, 45);
			pointer("pointercancel", 9, 45);
			pointer("pointercancel", 2, 45);
		});
		expect(document.querySelector('[data-slot="filters-drag-carry"]')).toBeNull();

		act((): void => {
			press(grip, 3);
			pointer("pointermove", 3, 45);
			window.dispatchEvent(new Event("blur"));
		});
		expect(document.querySelector('[data-slot="filters-drag-carry"]')).toBeNull();
	});

	it("starts a touch drag only after a still hold, and gives way to a scroll", (): void => {
		vi.useFakeTimers();
		const onDrop = vi.fn<(nodeId: string, details: FilterDropDetails) => void>();
		render(<DragHarness onDrop={onDrop} />);
		const { grip, rowA } = layOutRows();

		// Moved past the tolerance before the hold ends: the finger is scrolling.
		act((): void => {
			press(grip, 1, "touch");
			pointer("pointermove", 1, 40);
			vi.advanceTimersByTime(FILTER_DND_ACTIVATION.touchDelayMs);
		});
		expect(rowA.dataset.dragging).toBeUndefined();

		act((): void => {
			press(grip, 2, "touch");
			pointer("pointermove", 2, 11);
			vi.advanceTimersByTime(FILTER_DND_ACTIVATION.touchDelayMs);
		});
		expect(rowA.dataset.dragging).toBe("");
		act((): void => {
			pointer("pointermove", 2, 45);
			pointer("pointerup", 2, 45);
		});
		expect(onDrop).toHaveBeenCalledTimes(1);
	});

	it("scrolls its scroller while the pointer rests near either edge, and re-tests on a scroll", (): void => {
		const frames: FrameRequestCallback[] = [];
		vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback: FrameRequestCallback): number => {
			frames.push(callback);
			return frames.length;
		});
		vi.spyOn(window, "cancelAnimationFrame").mockImplementation((): void => undefined);
		const onDrop = vi.fn<(nodeId: string, details: FilterDropDetails) => void>();
		render(<ScrollingHarness onDrop={onDrop} />);
		const { grip } = layOutRows();
		const scroller = grip.closest<HTMLElement>("[style]");
		if (scroller === null) {
			throw new Error("no scroller");
		}

		act((): void => {
			press(grip, 1);
			// Near the bottom edge: the frame loop scrolls down.
			pointer("pointermove", 1, 95);
		});
		act((): void => {
			frames.shift()?.(0);
		});
		expect(scroller.scrollTop).toBeGreaterThan(0);

		act((): void => {
			fireEvent.scroll(scroller);
			// Near the top edge: it scrolls back up; in the middle it stops.
			pointer("pointermove", 1, 5);
			frames.shift()?.(0);
			pointer("pointermove", 1, 50);
			pointer("pointerup", 1, 50);
		});
		expect(scroller.scrollTop).toBeLessThan(400);
	});
});
