// @vitest-environment jsdom
// Creating from an empty track. The schedule hint follows a mouse over a schedulable row and creates a slot where it
// is pressed; it ignores touch, leaves with the pointer, and never offers a slot the consumer vetoes. With
// drag-create on, a press that never moved creates at the slot, through onSlotClick when that is wired. A consumer
// can draw its own hint.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Gantt } from "../gantt";
import type { GanttSlotDraft, GanttSlotInfo } from "../gantt-types";
import { GanttView } from "../gantt-view";
import { GanttTestProviders, stubGanttBrowserApis, TEST_CLOCK, TEST_EVENTS, TEST_RESOURCES, TEST_TIME_ZONE, utc } from "@workspace/ui/testing/gantt-testing";

/** Every element lays out 700px wide, so a pointer's x maps onto the week's axis. */
const TRACK_PX = 700;
const ROW_PX = 40;

function wideLayout(): DOMRect {
	return new DOMRect(0, 0, TRACK_PX, ROW_PX);
}

beforeEach((): void => {
	stubGanttBrowserApis();
	vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(wideLayout);
});

afterEach((): void => {
	cleanup();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

interface CreateProps {
	readonly dragCreate?: boolean;
	readonly onSelectSlot?: (slot: GanttSlotDraft) => void;
	readonly onSlotClick?: (slot: GanttSlotInfo) => void;
	readonly canSelectSlot?: (slot: GanttSlotDraft) => boolean;
	readonly renderScheduleHint?: () => React.ReactNode;
}

function renderGantt(props: CreateProps): void {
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
			{...props}>
			<GanttView />
		</Gantt>,
		{ wrapper: GanttTestProviders },
	);
}

/** The timeline row of the "Build" resource. */
function buildTrack(): HTMLElement {
	const track = document.querySelector<HTMLElement>('[data-gantt-row-id="build"][data-gantt-row]');
	if (track === null) {
		throw new Error("no Build track");
	}
	return track;
}

function hover(pointerType: string, clientX: number): void {
	act((): void => {
		fireEvent.pointerMove(buildTrack(), { pointerType, clientX, clientY: ROW_PX / 2 });
	});
}

function hintTile(): HTMLElement | null {
	return document.querySelector<HTMLElement>("[data-slot=gantt-schedule-hint-tile]");
}

describe("GanttView schedule hint", (): void => {
	it("follows a mouse over an empty track and creates a slot where it is pressed", (): void => {
		const onSelectSlot = vi.fn<(slot: GanttSlotDraft) => void>();
		renderGantt({ onSelectSlot });

		hover("mouse", TRACK_PX / 4);
		const tile = hintTile();
		expect(tile).not.toBeNull();
		act((): void => {
			fireEvent.pointerDown(tile ?? document.body, { pointerType: "mouse", button: 0 });
			fireEvent.click(tile ?? document.body);
		});

		expect(onSelectSlot).toHaveBeenCalledWith(expect.objectContaining({ resourceId: "build" }));
		expect(hintTile()).toBeNull();
	});

	it("ignores touch, and leaves with the pointer", (): void => {
		renderGantt({ onSelectSlot: vi.fn() });

		hover("touch", TRACK_PX / 4);
		expect(hintTile()).toBeNull();

		hover("mouse", TRACK_PX / 4);
		hover("mouse", TRACK_PX / 4);
		expect(hintTile()).not.toBeNull();
		act((): void => {
			fireEvent.pointerLeave(buildTrack());
		});
		expect(hintTile()).toBeNull();
	});

	it("never offers a slot the consumer vetoes", (): void => {
		renderGantt({ onSelectSlot: vi.fn(), canSelectSlot: (): boolean => false });

		hover("mouse", TRACK_PX / 4);

		expect(hintTile()).toBeNull();
	});

	it("draws the consumer's own hint", (): void => {
		renderGantt({ onSelectSlot: vi.fn(), renderScheduleHint: (): React.ReactNode => <span>Book here</span> });

		hover("mouse", TRACK_PX / 4);

		expect(screen.getByText("Book here")).toBeTruthy();
	});
});

describe("GanttView drag-create press", (): void => {
	it("creates at the slot on a press that never moved", (): void => {
		const onSelectSlot = vi.fn<(slot: GanttSlotDraft) => void>();
		renderGantt({ dragCreate: true, onSelectSlot });

		act((): void => {
			fireEvent.click(buildTrack(), { clientX: TRACK_PX / 2 });
		});

		expect(onSelectSlot).toHaveBeenCalledWith(expect.objectContaining({ resourceId: "build" }));
	});

	it("creates through onSlotClick when that is wired", (): void => {
		const onSlotClick = vi.fn<(slot: GanttSlotInfo) => void>();
		renderGantt({ dragCreate: true, onSelectSlot: vi.fn(), onSlotClick });

		act((): void => {
			fireEvent.click(buildTrack(), { clientX: TRACK_PX / 2 });
		});

		expect(onSlotClick).toHaveBeenCalledWith(expect.objectContaining({ resourceId: "build" }), expect.anything());
	});

	it("leaves a vetoed press to the pan, and creates nothing", (): void => {
		const onSelectSlot = vi.fn<(slot: GanttSlotDraft) => void>();
		renderGantt({ dragCreate: true, onSelectSlot, canSelectSlot: (): boolean => false });

		act((): void => {
			fireEvent.pointerDown(buildTrack(), { pointerType: "mouse", button: 0, clientX: TRACK_PX / 2 });
			fireEvent.click(buildTrack(), { clientX: TRACK_PX / 2 });
		});

		expect(onSelectSlot).not.toHaveBeenCalled();
	});
});
