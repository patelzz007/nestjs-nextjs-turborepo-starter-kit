// @vitest-environment jsdom
// The bar gesture's guards. Pointer capture is an enhancement: a capture or release that throws a DOMException is
// ignored, and a held capture is released at the end. Escape cancels a drag uncommitted; another pointer's moves and
// lifts are not the drag's. With `enforceCanDrop`, a refused drop commits nothing. A press on the track creates
// nothing while slot selection is off.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Gantt } from "../gantt";
import { cancelActiveGanttGestures } from "../gantt-dnd";
import type { GanttEvent, GanttProposedUpdate, GanttSlotDraft, GanttUpdateResult } from "../gantt-types";
import { GanttView } from "../gantt-view";
import { GanttTestProviders, stubGanttBrowserApis, TEST_CLOCK, TEST_TIME_ZONE, utc } from "@workspace/ui/testing/gantt-testing";

const ALPHA: GanttEvent = { id: "a", title: "Alpha", start: utc(2026, 2, 9), end: utc(2026, 2, 10), allDay: true, resourceId: "r" };
const AXIS_RECT = DOMRect.fromRect({ x: 0, y: 0, width: 700, height: 32 });
const ROW_PX = 40;

type OnUpdate = (update: GanttProposedUpdate) => GanttUpdateResult;

interface HarnessProps {
	readonly onEventUpdate?: OnUpdate;
	readonly canDropEvent?: (update: GanttProposedUpdate) => boolean;
	readonly enforceCanDrop?: boolean;
	readonly onSelectSlot?: (slot: GanttSlotDraft) => void;
	readonly selectSlot?: boolean;
}

function Harness({ selectSlot = true, ...props }: HarnessProps): React.JSX.Element {
	return (
		<Gantt
			defaultEvents={[ALPHA]}
			resources={[{ id: "r", title: "Row R" }]}
			defaultScale="week"
			defaultDate={utc(2026, 2, 10)}
			timeZone={TEST_TIME_ZONE}
			clock={TEST_CLOCK}
			infiniteScroll={false}
			dragCreate
			interactions={{ selectSlot }}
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
		return DOMRect.fromRect({ x: 0, y: 0, width: 700, height: ROW_PX });
	});
});

afterEach((): void => {
	cancelActiveGanttGestures();
	cleanup();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

function bar(): HTMLElement {
	return screen.getByRole("button", { name: /Alpha/u });
}

function down(target: HTMLElement, pointerId: number, clientX: number): void {
	fireEvent.pointerDown(target, { pointerId, button: 0, clientX, clientY: 20, pointerType: "mouse" });
}

function move(pointerId: number, clientX: number): void {
	fireEvent.pointerMove(window, { pointerId, clientX, clientY: 20 });
}

function up(pointerId: number, clientX: number): void {
	fireEvent.pointerUp(window, { pointerId, clientX, clientY: 20 });
}

/** What a browser throws for a pointer that is already gone. */
function throwDomException(): void {
	throw new DOMException("No active pointer", "NotFoundError");
}

function refuseDrop(): boolean {
	return false;
}

describe("gantt gesture guards", () => {
	it("ignores a capture that throws, and releases a held capture at the end", (): void => {
		const onEventUpdate = vi.fn<OnUpdate>((): GanttUpdateResult => undefined);
		render(<Harness onEventUpdate={onEventUpdate} />, { wrapper: GanttTestProviders });
		HTMLElement.prototype.setPointerCapture = vi.fn(throwDomException);
		HTMLElement.prototype.hasPointerCapture = vi.fn((): boolean => true);
		const release = vi.fn(throwDomException);
		HTMLElement.prototype.releasePointerCapture = release;

		act((): void => {
			down(bar(), 1, 150);
			move(1, 350);
			up(1, 350);
		});
		expect(release).toHaveBeenCalled();
		expect(onEventUpdate).toHaveBeenCalledTimes(1);
	});

	it("cancels on Escape, and ignores another pointer's moves and lifts", (): void => {
		const onEventUpdate = vi.fn<OnUpdate>((): GanttUpdateResult => undefined);
		render(<Harness onEventUpdate={onEventUpdate} />, { wrapper: GanttTestProviders });

		act((): void => {
			down(bar(), 1, 150);
			move(1, 350);
			move(9, 550);
			up(9, 550);
		});
		act((): void => {
			fireEvent.keyDown(window, { key: "Shift" });
			fireEvent.keyDown(window, { key: "Escape" });
			up(1, 350);
		});
		expect(onEventUpdate).not.toHaveBeenCalled();
	});

	it("commits nothing for a refused drop when the refusal is enforced, and creates nothing with slots off", (): void => {
		const onEventUpdate = vi.fn<OnUpdate>((): GanttUpdateResult => undefined);
		const onSelectSlot = vi.fn<(slot: GanttSlotDraft) => void>();
		const { rerender } = render(<Harness onEventUpdate={onEventUpdate} canDropEvent={refuseDrop} enforceCanDrop />, { wrapper: GanttTestProviders });
		act((): void => {
			down(bar(), 1, 150);
			move(1, 350);
			up(1, 350);
		});
		expect(onEventUpdate).not.toHaveBeenCalled();

		rerender(<Harness onSelectSlot={onSelectSlot} selectSlot={false} />);
		const track = document.querySelector<HTMLElement>('[data-gantt-row][data-gantt-resource="r"]');
		if (track === null) {
			throw new Error("no track");
		}
		act((): void => {
			down(track, 2, 400);
			move(2, 600);
			up(2, 600);
		});
		expect(onSelectSlot).not.toHaveBeenCalled();
	});
});
