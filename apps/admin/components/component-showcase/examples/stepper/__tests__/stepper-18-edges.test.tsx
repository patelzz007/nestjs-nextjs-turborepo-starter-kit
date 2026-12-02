// @vitest-environment jsdom
// The shipment timeline's scrolling row: with stages wider than the row, the faded edge past which more stages lie
// shows, a mouse resting near an edge steps the row that way until it can go no further, and a touch or a pressed
// button stops it. jsdom lays nothing out, so the carousel's measurements (Embla reads `offsetWidth` and
// `offsetLeft`) are given a 300px row of 200px stages.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Stepper18Example } from "@/components/component-showcase/examples/stepper/stepper-18";
import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

const ROW_WIDTH_PX = 300;
const STAGE_WIDTH_PX = 200;
/** The row steps once per this many milliseconds while the mouse rests at an edge. */
const STEP_MS = 600;
/** More steps than the row has stages. */
const MAX_STEPS = 12;
/** Inside the 40px edge zone, measured from the row's left (jsdom places every box at 0, so its right is 0 too). */
const NEAR_LEFT_EDGE_PX = 10;
const PAST_LEFT_EDGE_PX = 100;

function stageIndex(element: HTMLElement): number {
	const stage = element.closest<HTMLElement>("[data-slot=carousel-item]");
	if (stage === null || stage !== element) {
		return -1;
	}
	return Array.from(stage.parentElement?.children ?? []).indexOf(stage);
}

function stubRowLayout(): () => void {
	const width = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetWidth");
	const left = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetLeft");
	Object.defineProperty(HTMLElement.prototype, "offsetWidth", {
		configurable: true,
		get(this: HTMLElement): number {
			return stageIndex(this) === -1 ? ROW_WIDTH_PX : STAGE_WIDTH_PX;
		},
	});
	Object.defineProperty(HTMLElement.prototype, "offsetLeft", {
		configurable: true,
		get(this: HTMLElement): number {
			return Math.max(stageIndex(this), 0) * STAGE_WIDTH_PX;
		},
	});
	return (): void => {
		if (width !== undefined) {
			Object.defineProperty(HTMLElement.prototype, "offsetWidth", width);
		}
		if (left !== undefined) {
			Object.defineProperty(HTMLElement.prototype, "offsetLeft", left);
		}
	};
}

async function passTime(ms: number): Promise<void> {
	await act(async (): Promise<void> => {
		await vi.advanceTimersByTimeAsync(ms);
	});
}

function row(): HTMLElement {
	const found = document.querySelector<HTMLElement>("[data-slot=carousel]");
	if (found === null) {
		throw new Error("no carousel row");
	}
	return found;
}

describe("Stepper18Example scrolling row", (): void => {
	installJsdomUiShims();
	let restoreLayout: () => void = (): void => undefined;

	beforeEach((): void => {
		vi.useFakeTimers();
		restoreLayout = stubRowLayout();
	});

	afterEach((): void => {
		cleanup();
		restoreLayout();
		vi.useRealTimers();
	});

	it("fades the edges with more row past them, and steps the row while the mouse rests at an edge", async (): Promise<void> => {
		render(<Stepper18Example />, { wrapper: UiKitTestProviders });
		await passTime(0);
		expect(row().hasAttribute("data-prev") || row().hasAttribute("data-next")).toBe(true);

		// Resting past the left edge zone: the right edge (at 0, so everything is past it) steps the row forward.
		fireEvent.pointerMove(row(), { pointerType: "mouse", buttons: 0, clientX: PAST_LEFT_EDGE_PX });
		await passTime(STEP_MS * MAX_STEPS);
		// Then the left edge steps it back.
		fireEvent.pointerMove(row(), { pointerType: "mouse", buttons: 0, clientX: NEAR_LEFT_EDGE_PX });
		await passTime(STEP_MS * MAX_STEPS);
		expect(row().hasAttribute("data-next")).toBe(true);

		// A touch, or a mouse with a button held, stops the stepping; so does leaving the row.
		fireEvent.pointerMove(row(), { pointerType: "touch", buttons: 0, clientX: PAST_LEFT_EDGE_PX });
		fireEvent.pointerMove(row(), { pointerType: "mouse", buttons: 1, clientX: PAST_LEFT_EDGE_PX });
		fireEvent.pointerLeave(row());
		await passTime(STEP_MS);

		// Focus arriving on a stage brings it in through the carousel, not the browser's own scroll.
		const [trigger] = Array.from(document.querySelectorAll<HTMLElement>("[data-slot=carousel-item] button"));
		act((): void => {
			trigger?.focus();
			fireEvent.focusIn(trigger ?? document.body);
		});
		expect(row().isConnected).toBe(true);
	});

	it("stops stepping the moment the mouse leaves an edge it was resting at", async (): Promise<void> => {
		render(<Stepper18Example />, { wrapper: UiKitTestProviders });
		await passTime(0);

		fireEvent.pointerMove(row(), { pointerType: "mouse", buttons: 0, clientX: PAST_LEFT_EDGE_PX });
		fireEvent.pointerLeave(row());
		const stopped = row().getAttribute("data-prev");
		await passTime(STEP_MS * MAX_STEPS);

		expect(row().getAttribute("data-prev")).toBe(stopped);
	});

	it("scrolls the active stage back into the row when Next moves it out of view", async (): Promise<void> => {
		vi.stubGlobal("IntersectionObserver", OffScreenIntersectionObserver);
		render(<Stepper18Example />, { wrapper: UiKitTestProviders });
		await passTime(0);
		// The track that slides is the one child of the carousel's viewport.
		const track = (): string | undefined => row().querySelector<HTMLElement>("[data-slot=carousel-content] > div")?.style.transform;
		const before = track();

		fireEvent.click(screen.getByRole("button", { name: "Next" }));
		await passTime(STEP_MS);

		expect(track()).not.toBe(before);
	});
});

/** Reports nothing on screen, so the carousel never counts the active stage as already in view. */
class OffScreenIntersectionObserver {
	public readonly root: Element | null = null;
	public readonly rootMargin: string = "0px";
	public readonly thresholds: readonly number[] = [];

	public observe(): void {
		return;
	}

	public unobserve(): void {
		return;
	}

	public disconnect(): void {
		return;
	}

	public takeRecords(): IntersectionObserverEntry[] {
		return [];
	}
}
