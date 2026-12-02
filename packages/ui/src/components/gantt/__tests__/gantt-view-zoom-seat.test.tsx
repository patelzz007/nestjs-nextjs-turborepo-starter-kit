// @vitest-environment jsdom
// A zoom the parent changes keeps the instant at the centre of the view: the view reports its centre as it settles,
// and after the zoom the viewport is re-seated on that instant. Before the viewport has a width the seat waits for
// one, a few frames at most.
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Gantt } from "../gantt";
import { GanttView } from "../gantt-view";
import { GanttTestProviders, stubGanttBrowserApis, TEST_CLOCK, TEST_EVENTS, TEST_RESOURCES, TEST_TIME_ZONE, utc } from "@workspace/ui/testing/gantt-testing";

const AXIS_PX = 2000;
const PANE_PX = 500;

beforeEach((): void => {
	stubGanttBrowserApis();
});

afterEach((): void => {
	cleanup();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

function Timeline({ zoom }: { readonly zoom: number }): React.JSX.Element {
	return (
		<Gantt
			defaultEvents={TEST_EVENTS}
			resources={TEST_RESOURCES}
			defaultScale="week"
			defaultDate={utc(2026, 2, 10)}
			timeZone={TEST_TIME_ZONE}
			clock={TEST_CLOCK}
			infiniteScroll={false}
			zoom={zoom}>
			<GanttView />
		</Gantt>
	);
}

function timelineViewport(container: HTMLElement): HTMLElement {
	const viewport = container.querySelector<HTMLElement>("[data-gantt-axis]")?.closest<HTMLElement>("[data-slot=scroll-area-viewport]");
	if (viewport === null || viewport === undefined) {
		throw new Error("no timeline viewport");
	}
	return viewport;
}

/** The layout jsdom cannot give: the viewport's width, and the axis's. */
function layOut(viewport: HTMLElement, clientWidth: number): void {
	Object.defineProperty(viewport, "clientWidth", { configurable: true, get: (): number => clientWidth });
	Object.defineProperty(viewport, "scrollWidth", { configurable: true, get: (): number => AXIS_PX });
	const axis = viewport.querySelector<HTMLElement>("[data-gantt-axis]");
	if (axis !== null) {
		Object.defineProperty(axis, "offsetWidth", { configurable: true, get: (): number => AXIS_PX });
	}
}

describe("GanttView zoom seat", () => {
	it("re-seats the viewport on its centre after the parent zooms", async (): Promise<void> => {
		const { container, rerender } = render(<Timeline zoom={1} />, { wrapper: GanttTestProviders });
		const viewport = timelineViewport(container);
		layOut(viewport, PANE_PX);
		viewport.scrollLeft = 300;
		act((): void => {
			viewport.dispatchEvent(new Event("scroll"));
		});
		await act(
			(): Promise<void> =>
				new Promise<void>((resolve): void => {
					requestAnimationFrame((): void => {
						resolve();
					});
				}),
		);

		// The axis is stubbed at one width, so the remembered centre seats the view back where it was measured.
		viewport.scrollLeft = 0;
		rerender(<Timeline zoom={1.5} />);
		await waitFor((): void => {
			expect(viewport.scrollLeft).toBe(300);
		});
	});

	it("waits a few frames for a viewport with no width before seating", async (): Promise<void> => {
		const { container, rerender } = render(<Timeline zoom={1} />, { wrapper: GanttTestProviders });
		const viewport = timelineViewport(container);
		layOut(viewport, PANE_PX);
		act((): void => {
			viewport.dispatchEvent(new Event("scroll"));
		});
		await act(
			(): Promise<void> =>
				new Promise<void>((resolve): void => {
					requestAnimationFrame((): void => {
						resolve();
					});
				}),
		);
		layOut(viewport, 0);
		const frames = vi.spyOn(window, "requestAnimationFrame");
		rerender(<Timeline zoom={2} />);
		await waitFor((): void => {
			expect(frames).toHaveBeenCalled();
		});
	});
});
