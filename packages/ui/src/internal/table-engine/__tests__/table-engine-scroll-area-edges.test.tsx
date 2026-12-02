// @vitest-environment jsdom
// The scroll area at its edges. A horizontal bar that reports no height takes the fallback size, and a track too short
// for the minimum thumb pins the thumb to the top. A footer with no rows, or one that does not stick, takes nothing off
// the track. Only end-pinned columns inset the horizontal bar at its end alone. Without MutationObserver or
// ResizeObserver the area still renders. A mutation that does not bring the table keeps waiting for it. A thumb drag
// once nothing is left to scroll moves nothing. A right-to-left page lays the area out right to left.
import { useDirection } from "@base-ui/react/direction-provider";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { computeTableEngineScrollbarMetrics, TableEngineScrollArea } from "../table-engine-scroll-area";
import { TableEngineTable } from "../table-engine-table";
import { TableEngineResizeObserverStub, TableEngineTestHarness } from "../testing/table-engine-test-harness";

const VIEWPORT_PX = 440;
const CONTENT_PX = 1_240;
const HEADER_PX = 40;
const WIDE_PX = 900;
const NARROW_PX = 600;
const TINY_TRACK_PX = 8;

const geometry = { scrollHeight: CONTENT_PX };

function stubGeometry(): void {
	vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(function clientHeight(this: HTMLElement): number {
		return this.getAttribute("data-slot") === "scroll-area-viewport" ? VIEWPORT_PX : 0;
	});
	vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockImplementation(function scrollHeight(this: HTMLElement): number {
		return this.getAttribute("data-slot") === "scroll-area-viewport" ? geometry.scrollHeight : 0;
	});
	vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(NARROW_PX);
	vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(NARROW_PX);
	vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function rect(this: Element): DOMRect {
		return this.tagName === "THEAD" ? new DOMRect(0, 0, NARROW_PX, HEADER_PX) : new DOMRect(0, 0, 10, VIEWPORT_PX);
	});
}

function runFramesNow(): void {
	vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback: FrameRequestCallback): number => {
		callback(0);
		return 1;
	});
	vi.spyOn(window, "cancelAnimationFrame").mockImplementation((): void => undefined);
}

function noAnimations(): Animation[] {
	return [];
}

beforeEach((): void => {
	geometry.scrollHeight = CONTENT_PX;
	vi.stubGlobal("ResizeObserver", TableEngineResizeObserverStub);
	HTMLElement.prototype.setPointerCapture = vi.fn();
	// jsdom has no Web Animations: Base UI's viewport reads them on a 0 ms timer that can fire before the test ends.
	Object.defineProperty(HTMLElement.prototype, "getAnimations", { configurable: true, value: noAnimations });
	stubGeometry();
	runFramesNow();
});

afterEach((): void => {
	cleanup();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
	Reflect.deleteProperty(HTMLElement.prototype, "getAnimations");
	document.documentElement.removeAttribute("dir");
});

function viewport(): HTMLElement {
	const found = document.querySelector<HTMLElement>('[data-slot="table-engine-scroll-area"] [data-slot="scroll-area-viewport"]');
	if (found === null) {
		throw new Error("no viewport");
	}
	return found;
}

function trackHeight(): number {
	const overlay = document.querySelector<HTMLElement>('[data-slot="table-engine-scrollbar-overlay"]');
	return Number.parseFloat(overlay?.style.getPropertyValue("--table-engine-scrollbar-track-height") ?? "");
}

describe("computeTableEngineScrollbarMetrics edges", () => {
	const BASE = { headerHeight: 0, footerHeight: 0, viewportHeight: VIEWPORT_PX, viewportWidth: NARROW_PX, scrollHeight: CONTENT_PX, scrollTop: 100, showHorizontal: true };

	it("gives a horizontal bar that reports no height the fallback size", (): void => {
		const metrics = computeTableEngineScrollbarMetrics({ ...BASE, scrollWidth: WIDE_PX, horizontalScrollbarHeight: 0 });

		expect(metrics.horizontalScrollbarSize).toBeGreaterThan(0);
	});

	it("pins the thumb to the top of a track shorter than the minimum thumb", (): void => {
		const metrics = computeTableEngineScrollbarMetrics({ ...BASE, headerHeight: VIEWPORT_PX - TINY_TRACK_PX, scrollWidth: NARROW_PX, horizontalScrollbarHeight: 0 });

		expect(metrics.thumbHeight).toBe(TINY_TRACK_PX);
		expect(metrics.thumbTop).toBe(0);
	});
});

describe("TableEngineScrollArea edges", () => {
	it("takes nothing off the track for a footer with no rows", (): void => {
		render(
			<TableEngineTestHarness tableLayout={{ headerSticky: true }}>
				<TableEngineScrollArea>
					<TableEngineTable footerContent={<React.Fragment />} />
				</TableEngineScrollArea>
			</TableEngineTestHarness>,
		);
		act((): void => {
			fireEvent.scroll(viewport());
		});

		expect(document.querySelector("tfoot")).not.toBeNull();
		expect(trackHeight()).toBe(VIEWPORT_PX - HEADER_PX);
	});

	it.each([
		{ pinned: { start: [], end: ["role"] }, insetStart: false, insetEnd: true },
		{ pinned: { start: ["name"], end: [] }, insetStart: true, insetEnd: false },
	])("insets the horizontal bar only beside the pinned side ($pinned)", ({ pinned, insetStart, insetEnd }): void => {
		// Base UI mounts the horizontal bar only over real sideways overflow.
		vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(WIDE_PX);
		render(
			<TableEngineTestHarness tableLayout={{ columnsPinnable: true }} tableOptions={{ initialState: { columnPinning: pinned } }}>
				<TableEngineScrollArea>
					<TableEngineTable />
				</TableEngineScrollArea>
			</TableEngineTestHarness>,
		);
		act((): void => {
			fireEvent.scroll(viewport());
		});

		const bar = document.querySelector<HTMLElement>('[data-slot="table-engine-scrollbar"][data-orientation="horizontal"]');
		expect(bar?.style.marginInlineStart !== "").toBe(insetStart);
		expect(bar?.style.marginInlineEnd !== "").toBe(insetEnd);
	});

	it("renders without MutationObserver or ResizeObserver", (): void => {
		vi.stubGlobal("MutationObserver", undefined);
		vi.stubGlobal("ResizeObserver", undefined);
		render(
			<TableEngineTestHarness tableLayout={{ headerSticky: true }}>
				<TableEngineScrollArea>
					<TableEngineTable />
				</TableEngineScrollArea>
			</TableEngineTestHarness>,
		);

		expect(viewport()).toBeDefined();
	});

	it("keeps waiting through a mutation that does not bring the table", async (): Promise<void> => {
		const phase: { set: (next: number) => void } = { set: (): void => undefined };
		function Later(): React.JSX.Element {
			const [step, setStep] = React.useState(0);
			phase.set = setStep;
			if (step === 0) {
				return <p>loading</p>;
			}
			// A different element, so the swap is a child-list mutation rather than a text change.
			return step === 1 ? <span>still loading</span> : <TableEngineTable />;
		}
		render(
			<TableEngineTestHarness tableLayout={{ headerSticky: true }}>
				<TableEngineScrollArea>
					<Later />
				</TableEngineScrollArea>
			</TableEngineTestHarness>,
		);
		// Mutation records arrive on a microtask: each step is observed on its own.
		await act(async (): Promise<void> => {
			phase.set(1);
			await Promise.resolve();
		});
		await act(async (): Promise<void> => {
			phase.set(2);
			await Promise.resolve();
		});
		act((): void => {
			fireEvent.scroll(viewport());
		});

		expect(document.querySelector('[data-slot="table-engine-scrollbar-overlay"]')).not.toBeNull();
	});

	it("moves nothing when a thumb drag finds nothing left to scroll", (): void => {
		render(
			<TableEngineTestHarness tableLayout={{ headerSticky: true }}>
				<TableEngineScrollArea>
					<TableEngineTable />
				</TableEngineScrollArea>
			</TableEngineTestHarness>,
		);
		act((): void => {
			fireEvent.scroll(viewport());
		});
		const thumb = document.querySelector<HTMLElement>('[data-slot="table-engine-scrollbar-overlay"] > div > div');
		if (thumb === null) {
			throw new Error("no thumb");
		}
		act((): void => {
			fireEvent.pointerDown(thumb, { pointerId: 1, clientY: 50 });
		});
		geometry.scrollHeight = VIEWPORT_PX;
		act((): void => {
			fireEvent.pointerMove(thumb, { pointerId: 1, clientY: 200 });
		});

		expect(viewport().scrollTop).toBe(0);
	});

	it("lays the area out right to left on a right-to-left page", (): void => {
		const original = window.getComputedStyle.bind(window);
		vi.spyOn(window, "getComputedStyle").mockImplementation((element: Element, pseudo?: string | null): CSSStyleDeclaration => {
			if (element.firstElementChild?.getAttribute("data-slot") === "table-engine-scroll-area") {
				const rtl = document.createElement("div");
				rtl.style.direction = "rtl";
				return rtl.style;
			}
			return original(element, pseudo);
		});
		function DirectionProbe(): React.JSX.Element {
			return <output>{useDirection()}</output>;
		}
		render(
			<TableEngineTestHarness>
				<TableEngineScrollArea>
					<DirectionProbe />
				</TableEngineScrollArea>
			</TableEngineTestHarness>,
		);

		expect(document.querySelector("output")?.textContent).toBe("rtl");
	});
});
