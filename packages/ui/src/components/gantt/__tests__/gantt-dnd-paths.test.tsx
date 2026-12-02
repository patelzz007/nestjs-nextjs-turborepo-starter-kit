// @vitest-environment jsdom
// The bar gestures' other paths. A bar dragged down lands on the row under the pointer (or the nearest one); a
// consumer can draw the drag preview and the resize indicator; a touch drag starts only after a still hold and
// gives way to a scroll; a drag held near the timeline's edge scrolls it; a drop back where it started commits
// nothing; a right press starts nothing; and a planned milestone moves as one instant.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Gantt } from "../gantt";
import { cancelActiveGanttGestures, GANTT_ACTIVATION } from "../gantt-dnd";
import type { GanttEvent, GanttProposedUpdate, GanttSlotDraft, GanttUpdateResult } from "../gantt-types";
import { GanttView } from "../gantt-view";
import { GanttTestProviders, stubGanttBrowserApis, TEST_CLOCK, TEST_TIME_ZONE, utc } from "@workspace/ui/testing/gantt-testing";

const ALPHA: GanttEvent = { id: "a", title: "Alpha", start: utc(2026, 2, 9), end: utc(2026, 2, 10), allDay: true, resourceId: "r" };
const MILESTONE: GanttEvent = { id: "m", title: "Sign-off", start: utc(2026, 2, 12), end: utc(2026, 2, 12), resourceId: "s" };

/** One week on a 700px axis: 100px per day, from Sun Mar 8. */
const AXIS_RECT = DOMRect.fromRect({ x: 0, y: 0, width: 700, height: 32 });
/** Rows 40px tall: r at 0–40, s at 40–80. */
const ROW_PX = 40;

type OnUpdate = (update: GanttProposedUpdate) => GanttUpdateResult;

interface HarnessProps {
	readonly onEventUpdate: OnUpdate;
	readonly renderDragPreview?: () => React.ReactNode;
	readonly renderResizeIndicator?: () => React.ReactNode;
}

function Harness({ onEventUpdate, renderDragPreview, renderResizeIndicator }: HarnessProps): React.JSX.Element {
	return (
		<Gantt
			defaultEvents={[ALPHA, MILESTONE]}
			resources={[
				{ id: "r", title: "Row R" },
				{ id: "s", title: "Row S" },
			]}
			defaultScale="week"
			defaultDate={utc(2026, 2, 10)}
			timeZone={TEST_TIME_ZONE}
			clock={TEST_CLOCK}
			infiniteScroll={false}
			onEventUpdate={onEventUpdate}
			{...(renderDragPreview === undefined ? {} : { renderDragPreview })}
			{...(renderResizeIndicator === undefined ? {} : { renderResizeIndicator })}>
			<GanttView />
		</Gantt>
	);
}

interface CreateHarnessProps {
	readonly onSelectSlot: (slot: GanttSlotDraft) => void;
	readonly canSelectSlot: (slot: GanttSlotDraft) => boolean;
}

function CreateHarness({ onSelectSlot, canSelectSlot }: CreateHarnessProps): React.JSX.Element {
	return (
		<Gantt
			defaultEvents={[ALPHA]}
			resources={[
				{ id: "r", title: "Row R" },
				{ id: "s", title: "Row S" },
			]}
			defaultScale="week"
			defaultDate={utc(2026, 2, 10)}
			timeZone={TEST_TIME_ZONE}
			clock={TEST_CLOCK}
			infiniteScroll={false}
			dragCreate
			onSelectSlot={onSelectSlot}
			canSelectSlot={canSelectSlot}>
			<GanttView />
		</Gantt>
	);
}

function allowSlot(): boolean {
	return true;
}

function vetoSlot(): boolean {
	return false;
}

/** The axis 700px wide, each timeline row 40px tall in tree order, the timeline viewport 700px wide. */
function stubLayout(): void {
	vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function layout(this: Element): DOMRect {
		if (this.hasAttribute("data-gantt-axis")) {
			return AXIS_RECT;
		}
		const resource = this.getAttribute("data-gantt-resource");
		if (resource !== null && this.hasAttribute("data-gantt-row")) {
			const top = resource === "s" ? ROW_PX : 0;
			return DOMRect.fromRect({ x: 0, y: top, width: 700, height: ROW_PX });
		}
		return DOMRect.fromRect({ x: 0, y: 0, width: 700, height: 400 });
	});
}

function down(target: HTMLElement, pointerId: number, clientX: number, clientY: number, init: PointerEventInit = {}): void {
	fireEvent.pointerDown(target, { pointerId, button: 0, clientX, clientY, pointerType: "mouse", ...init });
}

function move(pointerId: number, clientX: number, clientY: number): void {
	fireEvent.pointerMove(window, { pointerId, clientX, clientY });
}

function up(pointerId: number, clientX: number, clientY: number): void {
	fireEvent.pointerUp(window, { pointerId, clientX, clientY });
}

function bar(name: RegExp): HTMLElement {
	return screen.getByRole("button", { name });
}

function preview(): React.ReactNode {
	return <span data-testid="custom-preview">moving</span>;
}

function indicator(): React.ReactNode {
	return <span data-testid="custom-indicator">resizing</span>;
}

beforeEach((): void => {
	stubGanttBrowserApis();
	stubLayout();
});

afterEach((): void => {
	cancelActiveGanttGestures();
	cleanup();
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe("gantt bar gesture paths", (): void => {
	it("creates a slot on the row it was started on (a bar's move keeps its own row), unless the slot is vetoed", (): void => {
		const onSelectSlot = vi.fn<(slot: GanttSlotDraft) => void>();
		const { rerender } = render(<CreateHarness onSelectSlot={onSelectSlot} canSelectSlot={allowSlot} />, { wrapper: GanttTestProviders });
		const rowS = document.querySelector<HTMLElement>('[data-gantt-row][data-gantt-resource="s"]');
		if (rowS === null) {
			throw new Error("no row S");
		}

		act((): void => {
			down(rowS, 1, 100, 60);
			move(1, 300, 60);
			up(1, 300, 60);
		});
		expect(onSelectSlot.mock.lastCall?.at(0)?.resourceId).toBe("s");

		onSelectSlot.mockClear();
		rerender(<CreateHarness onSelectSlot={onSelectSlot} canSelectSlot={vetoSlot} />);
		act((): void => {
			down(rowS, 2, 100, 60);
			move(2, 300, 60);
			up(2, 300, 60);
		});
		expect(onSelectSlot).not.toHaveBeenCalled();
	});

	it("commits nothing for a drop back where it started, and starts nothing on a right press", (): void => {
		const onEventUpdate = vi.fn<OnUpdate>((): GanttUpdateResult => undefined);
		render(<Harness onEventUpdate={onEventUpdate} />, { wrapper: GanttTestProviders });

		act((): void => {
			down(bar(/Alpha/u), 1, 150, 20);
			move(1, 250, 20);
			move(1, 150, 20);
			up(1, 150, 20);
		});
		act((): void => {
			down(bar(/Alpha/u), 2, 150, 20, { button: 2 });
			move(2, 350, 20);
			up(2, 350, 20);
		});

		expect(onEventUpdate).not.toHaveBeenCalled();
	});

	it("draws the consumer's own drag preview and resize indicator", (): void => {
		const onEventUpdate = vi.fn<OnUpdate>((): GanttUpdateResult => undefined);
		render(<Harness onEventUpdate={onEventUpdate} renderDragPreview={preview} renderResizeIndicator={indicator} />, { wrapper: GanttTestProviders });

		act((): void => {
			down(bar(/Alpha/u), 1, 150, 20);
			move(1, 350, 20);
		});
		expect(screen.getByTestId("custom-preview")).toBeTruthy();
		act((): void => {
			up(1, 350, 20);
		});

		const endHandle = document.querySelector<HTMLElement>("[data-slot=gantt-resize-handle][data-edge=end]");
		act((): void => {
			down(endHandle ?? document.body, 2, 400, 20);
			move(2, 600, 20);
		});
		expect(screen.getByTestId("custom-indicator")).toBeTruthy();
		act((): void => {
			up(2, 600, 20);
		});
		expect(onEventUpdate).toHaveBeenCalledTimes(2);
	});

	it("starts a touch drag only after a still hold, and gives way to a scroll", async (): Promise<void> => {
		const onEventUpdate = vi.fn<OnUpdate>((): GanttUpdateResult => undefined);
		render(<Harness onEventUpdate={onEventUpdate} />, { wrapper: GanttTestProviders });
		// The hold runs on the real clock: fake timers would also fire the scroll area's own animation timeout, which
		// jsdom cannot serve.
		const hold = async (): Promise<void> => {
			await act(async (): Promise<void> => {
				await new Promise<void>((resolve): void => {
					setTimeout(resolve, GANTT_ACTIVATION.touchDelayMs + 20);
				});
			});
		};

		act((): void => {
			down(bar(/Alpha/u), 1, 150, 20, { pointerType: "touch" });
			move(1, 150, 120);
		});
		await hold();
		act((): void => {
			up(1, 150, 120);
		});
		expect(onEventUpdate).not.toHaveBeenCalled();

		act((): void => {
			down(bar(/Alpha/u), 2, 150, 20, { pointerType: "touch" });
		});
		await hold();
		act((): void => {
			move(2, 350, 20);
			up(2, 350, 20);
		});
		expect(onEventUpdate).toHaveBeenCalledTimes(1);
	});

	it("scrolls the timeline while a drag rests near either edge", (): void => {
		const frames: FrameRequestCallback[] = [];
		vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback: FrameRequestCallback): number => {
			frames.push(callback);
			return frames.length;
		});
		const onEventUpdate = vi.fn<OnUpdate>((): GanttUpdateResult => undefined);
		render(<Harness onEventUpdate={onEventUpdate} />, { wrapper: GanttTestProviders });
		const viewport = document.querySelector<HTMLElement>("[data-slot=gantt-timeline-pane] [data-slot=scroll-area-viewport]");
		if (viewport === null) {
			throw new Error("no timeline viewport");
		}
		viewport.scrollLeft = 200;

		act((): void => {
			down(bar(/Alpha/u), 1, 150, 20);
			move(1, 695, 20);
		});
		act((): void => {
			for (const frame of frames.splice(0)) {
				frame(0);
			}
		});
		const scrolledRight = viewport.scrollLeft;
		act((): void => {
			move(1, 5, 20);
			for (const frame of frames.splice(0)) {
				frame(0);
			}
			move(1, 350, 20);
			for (const frame of frames.splice(0)) {
				frame(0);
			}
			up(1, 350, 20);
		});

		expect(scrolledRight).toBeGreaterThan(200);
		expect(viewport.scrollLeft).toBeLessThan(scrolledRight);
	});

	it("moves a planned milestone as one instant", (): void => {
		const onEventUpdate = vi.fn<OnUpdate>((): GanttUpdateResult => undefined);
		render(<Harness onEventUpdate={onEventUpdate} />, { wrapper: GanttTestProviders });

		act((): void => {
			down(bar(/Sign-off/u), 1, 450, 60);
			move(1, 550, 60);
			up(1, 550, 60);
		});

		const update = onEventUpdate.mock.lastCall?.at(0);
		expect(update?.start.getTime()).toBe(update?.end.getTime());
	});
});
