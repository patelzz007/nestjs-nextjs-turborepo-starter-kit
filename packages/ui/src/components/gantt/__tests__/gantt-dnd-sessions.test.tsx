// @vitest-environment jsdom
// More of a gesture's life: a short resize shows no day count; "reject" overlap blocks a drop onto a neighbour; the
// consumer's own preview and indicator appear once React has drawn them; a touch hold survives a small wobble; a
// drag that lost its axis proposes nothing; a drag parked at the timeline's start scrolls no further; a create
// proposal repeats nothing, and one vetoed by canSelectSlot selects nothing; another pointer's cancel is not the
// gesture's; and a right press on the track creates nothing.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Gantt } from "../gantt";
import { cancelActiveGanttGestures, GANTT_ACTIVATION, useGanttGestures } from "../gantt-dnd";
import { MS_PER_DAY } from "../gantt-lib";
import type { GanttEvent, GanttOverlapPolicy, GanttProposedUpdate, GanttSlotDraft, GanttUpdateResult } from "../gantt-types";
import { GanttView } from "../gantt-view";
import { GanttTestProviders, stubGanttBrowserApis, TEST_CLOCK, TEST_TIME_ZONE, utc } from "@workspace/ui/testing/gantt-testing";

const ALPHA: GanttEvent = { id: "a", title: "Alpha", start: utc(2026, 2, 9), end: utc(2026, 2, 10), allDay: true, resourceId: "r" };
const BETA: GanttEvent = { id: "b", title: "Beta", start: new Date(Date.UTC(2026, 2, 11, 10)), end: new Date(Date.UTC(2026, 2, 11, 12)), resourceId: "r" };

/** One week on a 700px axis: 100px per day, from Sun Mar 8. */
const AXIS_RECT = DOMRect.fromRect({ x: 0, y: 0, width: 700, height: 32 });
const ROW_PX = 40;

type OnUpdate = (update: GanttProposedUpdate) => GanttUpdateResult;

interface HarnessProps {
	readonly onEventUpdate?: OnUpdate;
	readonly overlap?: GanttOverlapPolicy;
	readonly renderDragPreview?: () => React.ReactNode;
	readonly renderResizeIndicator?: () => React.ReactNode;
	readonly onSelectSlot?: (slot: GanttSlotDraft) => void;
	readonly canSelectSlot?: (slot: GanttSlotDraft) => boolean;
}

function Harness(props: HarnessProps): React.JSX.Element {
	return (
		<Gantt
			defaultEvents={[ALPHA, BETA]}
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
			{...props}>
			<GanttView />
		</Gantt>
	);
}

beforeEach((): void => {
	stubGanttBrowserApis();
	vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function layout(this: Element): DOMRect {
		if (this.hasAttribute("data-gantt-axis")) {
			return AXIS_RECT;
		}
		const resource = this.getAttribute("data-gantt-resource");
		if (resource !== null && this.hasAttribute("data-gantt-row")) {
			return DOMRect.fromRect({ x: 0, y: resource === "s" ? ROW_PX : 0, width: 700, height: ROW_PX });
		}
		return DOMRect.fromRect({ x: 0, y: 0, width: 700, height: 400 });
	});
});

afterEach((): void => {
	cancelActiveGanttGestures();
	cleanup();
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

function down(target: Element, pointerId: number, clientX: number, clientY: number, init: PointerEventInit = {}): void {
	fireEvent.pointerDown(target, { pointerId, button: 0, clientX, clientY, pointerType: "mouse", ...init });
}

function move(pointerId: number, clientX: number, clientY: number): void {
	act((): void => {
		fireEvent.pointerMove(window, { pointerId, clientX, clientY });
	});
}

function up(pointerId: number, clientX: number, clientY: number): void {
	act((): void => {
		fireEvent.pointerUp(window, { pointerId, clientX, clientY });
	});
}

function bar(name: RegExp): HTMLElement {
	return screen.getByRole("button", { name });
}

function endHandle(name: RegExp): Element {
	const handle = bar(name).closest("[data-slot=gantt-bar]")?.querySelector("[data-slot=gantt-resize-handle][data-edge=end]") ?? null;
	if (handle === null) {
		throw new Error("no end handle");
	}
	return handle;
}

function rowS(): Element {
	const row = document.querySelector('[data-gantt-row][data-gantt-resource="s"]');
	if (row === null) {
		throw new Error("no row S");
	}
	return row;
}

function preview(): React.ReactNode {
	return <span data-testid="custom-preview">moving</span>;
}

function indicator(): React.ReactNode {
	return <span data-testid="custom-indicator">resizing</span>;
}

describe("gantt gesture sessions", (): void => {
	it("shows no day count while a timed bar is resized within a day", (): void => {
		const onEventUpdate = vi.fn<OnUpdate>((): GanttUpdateResult => undefined);
		render(<Harness onEventUpdate={onEventUpdate} />, { wrapper: GanttTestProviders });

		act((): void => {
			down(endHandle(/Beta/u), 1, 350, 20);
		});
		move(1, 360, 20);
		const duration = document.querySelector("[data-slot=gantt-resize-indicator] [data-slot=gantt-resize-duration]");
		up(1, 360, 20);

		expect(duration === null || duration.textContent === "").toBe(true);
		expect(onEventUpdate).toHaveBeenCalledOnce();
	});

	it("commits nothing when a drop overlaps a neighbour under the reject policy", (): void => {
		const onEventUpdate = vi.fn<OnUpdate>((): GanttUpdateResult => undefined);
		render(<Harness onEventUpdate={onEventUpdate} overlap="reject" />, { wrapper: GanttTestProviders });

		act((): void => {
			down(bar(/Alpha/u), 1, 150, 20);
		});
		move(1, 350, 20);
		up(1, 350, 20);

		expect(onEventUpdate).not.toHaveBeenCalled();
	});

	it("shows the consumer's preview and indicator once they are drawn", (): void => {
		const onEventUpdate = vi.fn<OnUpdate>((): GanttUpdateResult => undefined);
		render(<Harness onEventUpdate={onEventUpdate} renderDragPreview={preview} renderResizeIndicator={indicator} />, { wrapper: GanttTestProviders });

		act((): void => {
			down(bar(/Alpha/u), 1, 150, 20);
		});
		move(1, 300, 20);
		move(1, 320, 20);
		expect(screen.getByTestId("custom-preview").closest<HTMLElement>("[data-custom]")?.style.visibility).toBe("visible");
		up(1, 320, 20);

		act((): void => {
			down(endHandle(/Beta/u), 2, 360, 20);
		});
		move(2, 400, 20);
		move(2, 420, 20);
		expect(screen.getByTestId("custom-indicator").closest<HTMLElement>("[data-custom]")?.style.visibility).toBe("visible");
		up(2, 420, 20);
	});

	it("keeps a touch hold through a small wobble, and ignores another pointer's cancel", (): void => {
		vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
		const onEventUpdate = vi.fn<OnUpdate>((): GanttUpdateResult => undefined);
		render(<Harness onEventUpdate={onEventUpdate} />, { wrapper: GanttTestProviders });

		act((): void => {
			down(bar(/Alpha/u), 1, 150, 20, { pointerType: "touch" });
		});
		move(1, 151, 21);
		act((): void => {
			fireEvent.pointerCancel(window, { pointerId: 9 });
			vi.advanceTimersByTime(GANTT_ACTIVATION.touchDelayMs + 1);
		});
		move(1, 350, 20);
		up(1, 350, 20);

		expect(onEventUpdate).toHaveBeenCalledOnce();
	});

	it("proposes nothing once the axis is gone, and scrolls no further at the timeline's start", (): void => {
		const frames: FrameRequestCallback[] = [];
		vi.spyOn(window, "requestAnimationFrame").mockImplementation((frame: FrameRequestCallback): number => {
			frames.push(frame);
			return frames.length;
		});
		const runFrames = (): void => {
			act((): void => {
				for (const frame of frames.splice(0)) {
					frame(0);
				}
			});
		};
		const onEventUpdate = vi.fn<OnUpdate>((): GanttUpdateResult => undefined);
		render(<Harness onEventUpdate={onEventUpdate} />, { wrapper: GanttTestProviders });

		const viewport = document.querySelector<HTMLElement>("[data-slot=gantt-timeline-pane] [data-slot=scroll-area-viewport]");
		const axis = document.querySelector("[data-gantt-axis]");
		const parent = axis?.parentElement;
		if (viewport === null || axis === null || parent === null || parent === undefined) {
			throw new Error("no timeline");
		}

		// Parked at the start: the edge scroll has nowhere to go.
		Object.defineProperty(viewport, "scrollLeft", { configurable: true, get: (): number => 0, set: (): void => undefined });
		act((): void => {
			down(bar(/Alpha/u), 1, 150, 20);
		});
		move(1, 5, 20);
		runFrames();
		up(1, 5, 20);

		// The axis leaves mid-drag: the edge scroll keeps the axis it measured.
		let scrollLeft = 0;
		Object.defineProperty(viewport, "scrollLeft", {
			configurable: true,
			get: (): number => scrollLeft,
			set: (value: number): void => {
				scrollLeft = value;
			},
		});
		act((): void => {
			down(bar(/Alpha/u), 2, 150, 20);
		});
		move(2, 695, 20);
		axis.remove();
		runFrames();
		up(2, 695, 20);
		expect(scrollLeft).toBeGreaterThan(0);

		// The axis leaves before the drag activates: nothing to measure, nothing proposed.
		act((): void => {
			down(bar(/Alpha/u), 3, 150, 20);
		});
		move(3, 350, 20);
		runFrames();
		up(3, 350, 20);
		parent.append(axis);

		expect(onEventUpdate).toHaveBeenCalledTimes(2);
	});

	it("repeats no create proposal, and selects nothing when the painted slot is vetoed", (): void => {
		const onSelectSlot = vi.fn<(slot: GanttSlotDraft) => void>();
		// The press's own slot is short and allowed; a slot painted over two days is not.
		const veto = vi.fn<(slot: GanttSlotDraft) => boolean>((slot: GanttSlotDraft): boolean => slot.end.getTime() - slot.start.getTime() <= MS_PER_DAY);
		render(<Harness onSelectSlot={onSelectSlot} canSelectSlot={veto} />, { wrapper: GanttTestProviders });

		act((): void => {
			down(rowS(), 1, 100, 60);
		});
		move(1, 300, 60);
		const callsAfterFirst = veto.mock.calls.length;
		move(1, 301, 60);
		up(1, 301, 60);

		expect(veto.mock.calls.length).toBe(callsAfterFirst);
		expect(onSelectSlot).not.toHaveBeenCalled();
	});
});

describe("useGanttGestures", (): void => {
	/** A press surface wired straight to the gestures' create, past the track's own checks. */
	function CreateProbe(): React.JSX.Element {
		const gestures = useGanttGestures();
		return <div data-testid="create-probe" onPointerDown={gestures.beginCreate} />;
	}

	function ProbeHarness({ onSelectSlot, selectSlot }: { readonly onSelectSlot: (slot: GanttSlotDraft) => void; readonly selectSlot: boolean }): React.JSX.Element {
		return (
			<Gantt
				defaultEvents={[]}
				resources={[{ id: "r", title: "Row R" }]}
				timeZone={TEST_TIME_ZONE}
				clock={TEST_CLOCK}
				onSelectSlot={onSelectSlot}
				interactions={{ selectSlot }}>
				<CreateProbe />
			</Gantt>
		);
	}

	it("starts no create from a right press, nor while slot selection is off", (): void => {
		const onSelectSlot = vi.fn<(slot: GanttSlotDraft) => void>();
		const { rerender } = render(<ProbeHarness onSelectSlot={onSelectSlot} selectSlot />, { wrapper: GanttTestProviders });

		act((): void => {
			down(screen.getByTestId("create-probe"), 1, 100, 20, { button: 2 });
		});
		move(1, 300, 20);
		up(1, 300, 20);

		rerender(<ProbeHarness onSelectSlot={onSelectSlot} selectSlot={false} />);
		act((): void => {
			down(screen.getByTestId("create-probe"), 2, 100, 20);
		});
		move(2, 300, 20);
		up(2, 300, 20);

		expect(onSelectSlot).not.toHaveBeenCalled();
		expect(document.body.classList.contains("gantt-dragging")).toBe(false);
	});
});
