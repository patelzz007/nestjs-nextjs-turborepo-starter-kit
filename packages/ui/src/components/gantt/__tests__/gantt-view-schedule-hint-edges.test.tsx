// @vitest-environment jsdom
// The schedule hint's quieter paths. On the first row the bubble sits below the hint, and a parent row takes the hint
// when parent scheduling is on. With drag-create on, the hint reads as a drag and a press on it starts the create
// instead of being swallowed. Without drag-create, a click on the empty track creates nothing. A milestone ghost is
// drawn as a lane-sized diamond, not a stretched bar.
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { cancelActiveGanttGestures } from "../gantt-dnd";
import { Gantt } from "../gantt";
import type { GanttSlotDraft } from "../gantt-types";
import { GanttView } from "../gantt-view";
import { ghostStyle, type GhostSnapshot } from "../gantt-view-rows";
import { UI_KIT_LABELS_EN } from "@workspace/ui/lib/labels/en";
import { GanttTestProviders, stubGanttBrowserApis, TEST_CLOCK, TEST_EVENTS, TEST_RESOURCES, TEST_TIME_ZONE, utc } from "@workspace/ui/testing/gantt-testing";

const TRACK_PX = 700;
const ROW_PX = 40;
const LANE_REM = 2;
const GHOST: GhostSnapshot = { from: 0.25, to: 0.25, valid: true, title: "Launch", kind: "move", occurrenceKey: "launch", milestone: true };

function wideLayout(): DOMRect {
	return new DOMRect(0, 0, TRACK_PX, ROW_PX);
}

beforeEach((): void => {
	stubGanttBrowserApis();
	vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(wideLayout);
});

afterEach((): void => {
	cancelActiveGanttGestures();
	cleanup();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

function renderGantt(props: { readonly dragCreate?: boolean; readonly onSelectSlot: (slot: GanttSlotDraft) => void }): void {
	render(
		<Gantt
			defaultEvents={TEST_EVENTS}
			resources={TEST_RESOURCES}
			defaultScale="week"
			defaultDate={utc(2026, 2, 10)}
			timeZone={TEST_TIME_ZONE}
			clock={TEST_CLOCK}
			infiniteScroll={false}
			displayScheduleHint
			parentScheduling
			{...props}>
			<GanttView />
		</Gantt>,
		{ wrapper: GanttTestProviders },
	);
}

function track(id: string): HTMLElement {
	const found = document.querySelector<HTMLElement>(`[data-gantt-row-id="${id}"][data-gantt-row]`);
	if (found === null) {
		throw new Error(`no ${id} track`);
	}
	return found;
}

function hover(id: string): void {
	act((): void => {
		fireEvent.pointerMove(track(id), { pointerType: "mouse", clientX: TRACK_PX / 4, clientY: ROW_PX / 2 });
	});
}

function hintTile(): HTMLElement | null {
	return document.querySelector<HTMLElement>("[data-slot=gantt-schedule-hint-tile]");
}

describe("GanttView schedule hint edges", (): void => {
	it("puts the first row's bubble below the hint, offered on a parent row with parent scheduling on", (): void => {
		renderGantt({ onSelectSlot: vi.fn() });
		hover("design");
		const bubble = document.querySelector("[data-slot=gantt-schedule-hint-bubble]");
		expect(bubble?.className).toContain("top-full");
		expect(hintTile()?.getAttribute("aria-label")).toBe(UI_KIT_LABELS_EN.gantt.scheduleHint);
	});

	it("reads as a drag with drag-create on, and a press on the hint starts the create", (): void => {
		renderGantt({ dragCreate: true, onSelectSlot: vi.fn() });
		hover("build");
		const tile = hintTile();
		expect(tile?.getAttribute("aria-label")).toBe(UI_KIT_LABELS_EN.gantt.scheduleHintDrag);
		act((): void => {
			fireEvent.pointerDown(tile ?? document.body, { pointerId: 1, button: 0, pointerType: "mouse", clientX: TRACK_PX / 4, clientY: ROW_PX / 2 });
		});
		act((): void => {
			fireEvent.pointerMove(window, { pointerId: 1, clientX: TRACK_PX / 2, clientY: ROW_PX / 2 });
		});
		expect(document.querySelector("[data-slot=gantt-slot-draft]")).not.toBeNull();
	});

	it("creates nothing from a click on the empty track without drag-create", (): void => {
		const onSelectSlot = vi.fn<(slot: GanttSlotDraft) => void>();
		renderGantt({ onSelectSlot });
		act((): void => {
			fireEvent.click(track("build"), { clientX: TRACK_PX / 2 });
		});
		expect(onSelectSlot).not.toHaveBeenCalled();
	});
});

describe("ghostStyle", (): void => {
	it("draws a milestone ghost as a lane-sized diamond", (): void => {
		const style = ghostStyle(GHOST, LANE_REM, 0, LANE_REM);
		expect(style.width).toBe(`${String(LANE_REM)}rem`);
		expect(style.insetInlineStart).not.toBe("25%");
	});
});
