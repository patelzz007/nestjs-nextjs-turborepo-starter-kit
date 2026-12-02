// @vitest-environment jsdom
// The two-panel group reads each panel's share back as it is resized from the keyboard.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Resizable10Example } from "@/components/component-showcase/examples/resizable/resizable-10";

/** The stub layout: every element is this wide and tall, so the group has room to divide. */
const WIDTH_PX = 400;
const HEIGHT_PX = 200;

/** jsdom never measures: this observer reports the stub size the moment an element is observed. */
class MeasuringResizeObserver {
	private readonly _callback: ResizeObserverCallback;

	public constructor(callback: ResizeObserverCallback) {
		this._callback = callback;
	}

	public observe(target: Element): void {
		const size: ResizeObserverSize = { inlineSize: WIDTH_PX, blockSize: HEIGHT_PX };
		const entry: ResizeObserverEntry = {
			target,
			borderBoxSize: [size],
			contentBoxSize: [size],
			devicePixelContentBoxSize: [size],
			contentRect: new DOMRect(0, 0, WIDTH_PX, HEIGHT_PX),
		};
		this._callback([entry], this);
	}

	public unobserve(): void {
		return;
	}

	public disconnect(): void {
		return;
	}
}

beforeEach((): void => {
	vi.stubGlobal("ResizeObserver", MeasuringResizeObserver);
	vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, WIDTH_PX, HEIGHT_PX));
	vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(WIDTH_PX);
	vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(HEIGHT_PX);
});

afterEach((): void => {
	cleanup();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

describe("Resizable10Example", (): void => {
	it("shows the panels' new shares after the handle moves", (): void => {
		render(<Resizable10Example />, { wrapper: UiKitTestProviders });
		expect(screen.getByText("30%")).toBeTruthy();

		act((): void => {
			fireEvent.keyDown(screen.getByRole("separator"), { key: "ArrowRight" });
		});

		expect(screen.queryByText("30%")).toBeNull();
	});
});
