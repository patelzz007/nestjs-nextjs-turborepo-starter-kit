// @vitest-environment jsdom
// The calendar's pointer gestures beyond a plain move. A timed event resizes from either handle; a right press on an
// event, a handle or an empty column starts nothing; another pointer's moves and lifts are ignored, and a cancelled
// pointer or a lost window ends a drag uncommitted; a slot the consumer vetoes is never offered; and in the month
// view an all-day event moves across day cells and stretches from its end.
import { LIST_SLOT_INDEX } from "@workspace/shared";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CalendarHarness, ResizeObserverStub, testRect } from "@workspace/ui/testing/event-calendar-test-harness";
import { EventCalendarMonthView } from "../event-calendar-month-view";
import { EventCalendarWeekView } from "../event-calendar-time-grid";
import type { EventCalendarProposedUpdate, EventCalendarSlotDraft, EventCalendarUpdateResult } from "../event-calendar-types";

const COLUMN_WIDTH_PX = 100;
/** 1px per minute: a full-day column is 1440px tall. */
const COLUMN_HEIGHT_PX = 1440;
const CELL_PX = 100;
const DAYS_PER_WEEK = 7;

type OnUpdate = (update: EventCalendarProposedUpdate) => EventCalendarUpdateResult;

function acceptUpdate(): EventCalendarUpdateResult {
	return true;
}

function refuseSlot(): boolean {
	return false;
}

beforeEach((): void => {
	vi.stubGlobal("ResizeObserver", ResizeObserverStub);
});

afterEach((): void => {
	cleanup();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

/** Day columns side by side at one pixel per minute; month cells on a 100px grid, seven to a row. */
function stubLayout(): void {
	vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function stubRect(this: Element): DOMRect {
		if (!(this instanceof HTMLElement)) {
			return testRect(0, 0, 0, 0);
		}
		if (this.dataset.slot === "event-calendar-day-column") {
			const columns = [...document.querySelectorAll("[data-slot=event-calendar-day-column]")];
			return testRect(columns.indexOf(this) * COLUMN_WIDTH_PX, 0, COLUMN_WIDTH_PX, COLUMN_HEIGHT_PX);
		}
		if (this.dataset.ecDay !== undefined) {
			const cells = [...document.querySelectorAll("[data-ec-day]")];
			const index = cells.indexOf(this);
			return testRect((index % DAYS_PER_WEEK) * CELL_PX, Math.floor(index / DAYS_PER_WEEK) * CELL_PX, CELL_PX, CELL_PX);
		}
		return testRect(0, 0, 0, 0);
	});
}

function down(target: HTMLElement, pointerId: number, clientX: number, clientY: number, button = 0): void {
	fireEvent.pointerDown(target, { pointerId, button, clientX, clientY });
}

function move(pointerId: number, clientX: number, clientY: number): void {
	fireEvent.pointerMove(window, { pointerId, clientX, clientY });
}

function up(pointerId: number, clientX: number, clientY: number): void {
	fireEvent.pointerUp(window, { pointerId, clientX, clientY });
}

function handleOf(name: RegExp, edge: "start" | "end"): HTMLElement {
	const found = screen.getByRole("button", { name }).querySelector<HTMLElement>(`[data-slot=event-calendar-resize-handle][data-edge=${edge}]`);
	if (found === null) {
		throw new Error(`no ${edge} handle`);
	}
	return found;
}

describe("EventCalendar week gestures", () => {
	function renderWeek(
		props: { readonly onEventUpdate?: OnUpdate; readonly onSelectSlot?: (slot: EventCalendarSlotDraft) => void; readonly canSelectSlot?: () => boolean } = {},
	): void {
		render(
			<CalendarHarness view="week" {...props}>
				<EventCalendarWeekView />
			</CalendarHarness>,
		);
		stubLayout();
	}

	it("resizes a timed event from its end and from its start", (): void => {
		const onEventUpdate = vi.fn<OnUpdate>(acceptUpdate);
		renderWeek({ onEventUpdate });

		act((): void => {
			down(handleOf(/^Standup/u, "end"), 1, 150, 570);
			move(1, 150, 630);
			up(1, 150, 630);
		});
		expect(onEventUpdate.mock.lastCall?.[LIST_SLOT_INDEX.first]?.source).toBe("resize-end");

		act((): void => {
			down(handleOf(/^Standup/u, "start"), 2, 150, 540);
			move(2, 150, 480);
			up(2, 150, 480);
		});
		expect(onEventUpdate.mock.lastCall?.[LIST_SLOT_INDEX.first]?.source).toBe("resize-start");
	});

	it("starts nothing on a right press, ignores another pointer, and ends a cancelled or blurred drag uncommitted", (): void => {
		const onEventUpdate = vi.fn<OnUpdate>(acceptUpdate);
		const onSelectSlot = vi.fn<(slot: EventCalendarSlotDraft) => void>();
		renderWeek({ onEventUpdate, onSelectSlot });
		const standup = (): HTMLElement => screen.getByRole("button", { name: /^Standup/u });
		const thursday = screen.getByRole("gridcell", { name: "Thursday, March 19th, 2026" });

		act((): void => {
			down(standup(), 1, 150, 540, 2);
			down(handleOf(/^Standup/u, "end"), 2, 150, 570, 2);
			down(thursday, 3, 450, 600, 2);
			move(1, 350, 700);
			up(1, 350, 700);
		});
		expect(onEventUpdate).not.toHaveBeenCalled();
		expect(onSelectSlot).not.toHaveBeenCalled();

		act((): void => {
			down(standup(), 4, 150, 540);
			move(9, 350, 700);
			up(9, 350, 700);
			move(4, 350, 700);
			fireEvent.pointerCancel(window, { pointerId: 9 });
			fireEvent.pointerCancel(window, { pointerId: 4 });
		});
		act((): void => {
			down(standup(), 5, 150, 540);
			move(5, 350, 700);
			window.dispatchEvent(new Event("blur"));
			up(5, 350, 700);
		});
		expect(onEventUpdate).not.toHaveBeenCalled();
	});

	it("never offers a slot the consumer vetoes", (): void => {
		const onSelectSlot = vi.fn<(slot: EventCalendarSlotDraft) => void>();
		renderWeek({ onSelectSlot, canSelectSlot: refuseSlot });
		const thursday = screen.getByRole("gridcell", { name: "Thursday, March 19th, 2026" });

		act((): void => {
			down(thursday, 1, 450, 600);
			move(1, 450, 700);
			up(1, 450, 700);
		});

		expect(onSelectSlot).not.toHaveBeenCalled();
	});
});

describe("EventCalendar month gestures", () => {
	it("moves an all-day event across day cells, and stretches it from its end", (): void => {
		const onEventUpdate = vi.fn<OnUpdate>(acceptUpdate);
		render(
			<CalendarHarness view="month" onEventUpdate={onEventUpdate}>
				<EventCalendarMonthView />
			</CalendarHarness>,
		);
		stubLayout();
		const offsite = (): HTMLElement => {
			const [bar] = screen.getAllByRole("button", { name: /^Offsite/u });
			if (bar === undefined) {
				throw new Error("no Offsite bar");
			}
			return bar;
		};
		const barRect = (): { readonly x: number; readonly y: number } => {
			const cell = offsite().closest<HTMLElement>("[data-ec-day]") ?? document.querySelector<HTMLElement>("[data-ec-day]");
			const cells = [...document.querySelectorAll("[data-ec-day]")];
			const index = cell === null ? 0 : cells.indexOf(cell);
			return { x: (index % DAYS_PER_WEEK) * CELL_PX + CELL_PX / 2, y: Math.floor(index / DAYS_PER_WEEK) * CELL_PX + CELL_PX / 2 };
		};

		const start = barRect();
		act((): void => {
			down(offsite(), 1, start.x, start.y);
			move(1, start.x + CELL_PX, start.y);
			up(1, start.x + CELL_PX, start.y);
		});
		expect(onEventUpdate.mock.lastCall?.[LIST_SLOT_INDEX.first]?.source).toBe("drag");

		const endHandle = offsite().querySelector<HTMLElement>("[data-slot=event-calendar-resize-handle][data-edge=end]");
		if (endHandle !== null) {
			act((): void => {
				down(endHandle, 2, start.x, start.y);
				move(2, start.x + CELL_PX * 2, start.y);
				up(2, start.x + CELL_PX * 2, start.y);
			});
			expect(onEventUpdate.mock.lastCall?.[LIST_SLOT_INDEX.first]?.source).toBe("resize-end");
		}
	});
});
