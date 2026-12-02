// @vitest-environment jsdom
// A timeline row's less common drawings. A milestone dragged shows a diamond ghost, marked invalid where the consumer
// refuses the drop. An outside label on a bar at the end of the range sits before the bar. A bar's own stacking order
// wins over the row's, and a single-track row stacks overlapping bars in the order they are drawn.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Gantt } from "../gantt";
import { cancelActiveGanttGestures } from "../gantt-dnd";
import type { GanttEvent, GanttProposedUpdate } from "../gantt-types";
import { GanttView } from "../gantt-view";
import { GanttTestProviders, stubGanttBrowserApis, TEST_CLOCK, TEST_TIME_ZONE, utc } from "@workspace/ui/testing/gantt-testing";

/** One week on a 700px axis: 100px per day, from Sun Mar 8. */
const AXIS_RECT = DOMRect.fromRect({ x: 0, y: 0, width: 700, height: 32 });
const ROW_PX = 40;
const OWN_LAYER = 42;

const MILESTONE: GanttEvent = { id: "m", title: "Sign-off", start: utc(2026, 2, 10), end: utc(2026, 2, 10), resourceId: "r" };
const LAST_DAY: GanttEvent = { id: "z", title: "Wrap", start: utc(2026, 2, 14), end: utc(2026, 2, 15), allDay: true, resourceId: "s", zIndex: OWN_LAYER };
const FIRST: GanttEvent = { id: "a", title: "Alpha", start: utc(2026, 2, 11), end: utc(2026, 2, 13), allDay: true, resourceId: "s" };
const SECOND: GanttEvent = { id: "b", title: "Beta", start: utc(2026, 2, 12), end: utc(2026, 2, 13), allDay: true, resourceId: "s" };

type CanDrop = (update: GanttProposedUpdate) => boolean;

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
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

function renderGantt(canDropEvent: CanDrop): void {
	render(
		<Gantt
			defaultEvents={[MILESTONE, LAST_DAY, FIRST, SECOND]}
			resources={[
				{ id: "r", title: "Row R" },
				{ id: "s", title: "Row S", scheduleMode: "single" },
			]}
			defaultScale="week"
			defaultDate={utc(2026, 2, 10)}
			timeZone={TEST_TIME_ZONE}
			clock={TEST_CLOCK}
			infiniteScroll={false}
			barLabel="outside"
			canDropEvent={canDropEvent}>
			<GanttView />
		</Gantt>,
		{ wrapper: GanttTestProviders },
	);
}

function barOf(title: string): HTMLElement {
	return screen.getByRole("button", { name: new RegExp(title, "u") });
}

function segmentOf(title: string): HTMLElement {
	const segment = barOf(title).closest<HTMLElement>("[data-lane]");
	if (segment === null) {
		throw new Error(`no segment for ${title}`);
	}
	return segment;
}

function ghost(): HTMLElement | null {
	return document.querySelector<HTMLElement>("[data-slot=gantt-drag-ghost]");
}

function dragMilestone(): void {
	const bar = barOf("Sign-off");
	act((): void => {
		fireEvent.pointerDown(bar, { pointerId: 1, button: 0, clientX: 250, clientY: 20, pointerType: "mouse" });
	});
	act((): void => {
		fireEvent.pointerMove(window, { pointerId: 1, clientX: 450, clientY: 20 });
	});
}

describe("GanttTimelineRow ghosts", () => {
	it("draws a milestone's ghost as a diamond, marked invalid where the drop is refused", (): void => {
		renderGantt((): boolean => false);
		dragMilestone();
		const drawn = ghost();
		expect(drawn?.hasAttribute("data-milestone")).toBe(true);
		expect(drawn?.hasAttribute("data-drop-invalid")).toBe(true);
		expect(drawn?.querySelector("span")?.className).toContain("border-destructive");
	});

	it("draws a valid milestone ghost in the event's colour", (): void => {
		renderGantt((): boolean => true);
		dragMilestone();
		const drawn = ghost();
		expect(drawn?.hasAttribute("data-drop-invalid")).toBe(false);
		expect(drawn?.querySelector("span")?.className).toContain("border-(--gantt-event-color)/70");
	});
});

describe("GanttTimelineRow bars", () => {
	it("puts an outside label before a bar at the range end, and stacks by the bar's own layer or the drawing order", (): void => {
		renderGantt((): boolean => true);
		const wrap = segmentOf("Wrap");
		expect(wrap.querySelector("[data-slot=gantt-bar-label]")?.getAttribute("data-placement")).toBe("before");
		expect(wrap.style.zIndex).toBe(String(OWN_LAYER));
		expect(Number(segmentOf("Beta").style.zIndex)).toBeGreaterThan(Number(segmentOf("Alpha").style.zIndex));
	});
});
