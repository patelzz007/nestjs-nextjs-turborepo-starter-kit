// @vitest-environment jsdom
// The row drag's quieter paths. A disabled drag or a secondary press starts nothing. Alt held before the drag starts
// begins it as a copy, and keys other than Alt leave the copy alone. A touch hold that never moved starts the drag
// without placing the carry. Near the top of a scroller already at its top the auto-scroll stops at once, and a
// release with a scroll frame pending cancels it.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { cancelActiveFilterDrags, FILTER_DND_ACTIVATION, useFilterRowDrag, type FilterDropDetails } from "../filters-dnd";

type OnDrop = (nodeId: string, details: FilterDropDetails) => void;

const SECONDARY_BUTTON = 2;
const ROW_PX = 20;
const SECOND_ROW_TOP = 30;
const SCROLLER_PX = 100;
const CONTENT_PX = 400;
const NEAR_TOP = 5;
const NEAR_BOTTOM = 95;
const PAST_B = 45;

interface HarnessProps {
	readonly onDrop: OnDrop;
	readonly disabled?: boolean;
}

function rect(top: number, height: number): DOMRect {
	return DOMRect.fromRect({ x: 0, y: top, width: 200, height });
}

function DragHarness({ onDrop, disabled = false }: HarnessProps): React.JSX.Element {
	const rootRef = React.useRef<HTMLDivElement | null>(null);
	const getRoot = React.useCallback((): HTMLDivElement | null => rootRef.current, []);
	const setScroller = React.useCallback((element: HTMLDivElement | null): void => {
		if (element === null) {
			return;
		}
		Object.defineProperty(element, "scrollHeight", { configurable: true, value: CONTENT_PX });
		Object.defineProperty(element, "clientHeight", { configurable: true, value: SCROLLER_PX });
		// A browser clamps the scroll to its extent; jsdom does not.
		let top = 0;
		Object.defineProperty(element, "scrollTop", {
			configurable: true,
			get: (): number => top,
			set: (next: number): void => {
				top = Math.min(Math.max(next, 0), CONTENT_PX - SCROLLER_PX);
			},
		});
		element.getBoundingClientRect = (): DOMRect => rect(0, SCROLLER_PX);
	}, []);
	const drag = useFilterRowDrag({ root: getRoot, onDrop, disabled });
	const first = drag("a");
	return (
		<div ref={setScroller} data-testid="scroller" style={{ overflowY: "auto" }}>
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
		</div>
	);
}

function layOutRows(): { readonly grip: HTMLElement; readonly rowA: HTMLElement } {
	const [rowA, rowB] = Array.from(document.querySelectorAll<HTMLElement>('[data-slot="filter-row"]'));
	if (rowA === undefined || rowB === undefined) {
		throw new Error("rows missing");
	}
	vi.spyOn(rowA, "getBoundingClientRect").mockReturnValue(rect(0, ROW_PX));
	vi.spyOn(rowB, "getBoundingClientRect").mockReturnValue(rect(SECOND_ROW_TOP, ROW_PX));
	return { grip: screen.getByRole("button", { name: "grip" }), rowA };
}

function pointer(type: string, pointerId: number, clientY: number): void {
	window.dispatchEvent(new PointerEvent(type, { pointerId, clientX: 10, clientY }));
}

function press(grip: HTMLElement, pointerId: number, init: { readonly button?: number; readonly pointerType?: string } = {}): void {
	fireEvent.pointerDown(grip, { pointerId, button: 0, clientX: 10, clientY: 10, pointerType: "mouse", ...init });
}

function key(type: "keydown" | "keyup", name: string): void {
	window.dispatchEvent(new KeyboardEvent(type, { key: name }));
}

afterEach((): void => {
	cancelActiveFilterDrags();
	cleanup();
	vi.useRealTimers();
	vi.restoreAllMocks();
});

describe("useFilterRowDrag refusals", () => {
	it("starts nothing while disabled or from a secondary press", (): void => {
		const onDrop = vi.fn<OnDrop>();
		const { rerender } = render(<DragHarness onDrop={onDrop} disabled />);
		const { grip, rowA } = layOutRows();
		act((): void => {
			press(grip, 1);
			pointer("pointermove", 1, PAST_B);
			pointer("pointerup", 1, PAST_B);
		});
		rerender(<DragHarness onDrop={onDrop} />);
		act((): void => {
			press(grip, 2, { button: SECONDARY_BUTTON });
			pointer("pointermove", 2, PAST_B);
			pointer("pointerup", 2, PAST_B);
		});
		expect(rowA.dataset.dragging).toBeUndefined();
		expect(onDrop).not.toHaveBeenCalled();
	});
});

describe("useFilterRowDrag copies and touches", () => {
	it("begins as a copy when Alt is held before the drag starts, and other keys leave it so", (): void => {
		const onDrop = vi.fn<OnDrop>();
		render(<DragHarness onDrop={onDrop} />);
		const { grip } = layOutRows();
		act((): void => {
			press(grip, 1);
			key("keydown", "Shift");
			key("keydown", "Alt");
			key("keyup", "Shift");
			window.dispatchEvent(new PointerEvent("pointermove", { pointerId: 1, clientX: 10, clientY: PAST_B, altKey: true }));
		});
		expect(document.body.style.cursor).toBe("copy");
		act((): void => {
			pointer("pointerup", 1, PAST_B);
		});
		expect(onDrop).toHaveBeenCalledWith("a", expect.objectContaining({ copy: true }));
	});

	it("starts a still touch hold without placing the carry by a move", (): void => {
		vi.useFakeTimers();
		render(<DragHarness onDrop={vi.fn<OnDrop>()} />);
		const { grip, rowA } = layOutRows();
		act((): void => {
			press(grip, 1, { pointerType: "touch" });
			vi.advanceTimersByTime(FILTER_DND_ACTIVATION.touchDelayMs);
		});
		expect(rowA.dataset.dragging).toBe("");
		expect(document.querySelector('[data-slot="filters-drag-carry"]')).not.toBeNull();
	});
});

describe("useFilterRowDrag auto-scroll ends", () => {
	it("stops at once at the top, and a release cancels a pending scroll frame", (): void => {
		const frames: FrameRequestCallback[] = [];
		vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback: FrameRequestCallback): number => {
			frames.push(callback);
			return frames.length;
		});
		const cancelFrame = vi.spyOn(window, "cancelAnimationFrame").mockImplementation((): void => undefined);
		render(<DragHarness onDrop={vi.fn<OnDrop>()} />);
		const { grip } = layOutRows();
		const scroller = screen.getByTestId("scroller");

		act((): void => {
			press(grip, 1);
			pointer("pointermove", 1, NEAR_TOP);
		});
		const pending = frames.length;
		act((): void => {
			frames.shift()?.(0);
		});
		expect(scroller.scrollTop).toBe(0);
		expect(frames).toHaveLength(pending - 1);

		act((): void => {
			pointer("pointermove", 1, NEAR_BOTTOM);
			pointer("pointerup", 1, NEAR_BOTTOM);
		});
		expect(cancelFrame).toHaveBeenCalled();
	});
});
