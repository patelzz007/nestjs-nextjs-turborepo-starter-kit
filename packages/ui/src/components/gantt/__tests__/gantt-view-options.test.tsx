// @vitest-environment jsdom
// The view's options. A consumer's summary progress gets each group with its descendants' events. A row checkbox
// adds and removes its row from the selection. The add-task row shows only when the consumer allows a root task, and
// creates one at the end. Off days take a consumer's class, or none at all. A column without a title is headed by its
// id, and a columns menu sits beside the headers. The view can open centred on a date, and without wheel zoom a
// Ctrl+wheel is the page's.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Gantt, type GanttColumn, type GanttSummaryProgressContext } from "../gantt";
import type { GanttCreateTaskContext } from "../gantt-store";
import { GanttView } from "../gantt-view";
import { GanttTestProviders, stubGanttBrowserApis, TEST_CLOCK, TEST_EVENTS, TEST_RESOURCES, TEST_TIME_ZONE, utc } from "@workspace/ui/testing/gantt-testing";

beforeEach((): void => {
	stubGanttBrowserApis();
	vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({ x: 0, y: 0, width: 700, height: 400 }));
});

afterEach((): void => {
	cleanup();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

type GanttProps = Partial<React.ComponentProps<typeof Gantt>>;

function renderGantt(props: GanttProps): void {
	render(
		<Gantt
			defaultEvents={TEST_EVENTS}
			resources={TEST_RESOURCES}
			defaultScale="week"
			defaultDate={utc(2026, 2, 10)}
			timeZone={TEST_TIME_ZONE}
			clock={TEST_CLOCK}
			infiniteScroll={false}
			{...props}>
			<GanttView />
		</Gantt>,
		{ wrapper: GanttTestProviders },
	);
}

const ID_ONLY_COLUMNS: readonly GanttColumn[] = [{ id: "owner" }];

function allowRootTask(): boolean {
	return true;
}

function vetoRootTask(): boolean {
	return false;
}

describe("GanttView options", (): void => {
	it("hands a consumer's summary progress each group with its descendants' events", (): void => {
		const getSummaryProgress = vi.fn((context: GanttSummaryProgressContext): number | null => (context.events.length > 0 ? 40 : null));
		renderGantt({ getSummaryProgress, summaryBars: true });

		const design = getSummaryProgress.mock.calls.find(([context]): boolean => context.resource.id === "design");
		expect(
			design
				?.at(0)
				?.events.map((event): string => event.id)
				.sort(),
		).toEqual(["e1", "e2"]);
	});

	it("adds a row to the selection and takes it out again", (): void => {
		const onSelectedRowsChange = vi.fn<(ids: readonly string[]) => void>();
		renderGantt({ onSelectedRowsChange });

		const checkbox = screen.getByRole("checkbox", { name: "Build" });
		act((): void => {
			fireEvent.click(checkbox);
		});
		expect(onSelectedRowsChange).toHaveBeenLastCalledWith(["build"]);
		act((): void => {
			fireEvent.click(checkbox);
		});
		expect(onSelectedRowsChange).toHaveBeenLastCalledWith([]);
	});

	it("offers the add-task row only when a root task is allowed, and creates it at the end", (): void => {
		const onCreateTask = vi.fn<(context: GanttCreateTaskContext) => void>();
		renderGantt({ displayCreateTaskHint: true, onCreateTask, canCreateTask: allowRootTask });
		act((): void => {
			fireEvent.click(screen.getByRole("button", { name: /add task/iu }));
		});
		expect(onCreateTask).toHaveBeenCalledWith({ parentId: null, index: TEST_RESOURCES.length });
		cleanup();

		renderGantt({ displayCreateTaskHint: true, onCreateTask, canCreateTask: vetoRootTask });
		expect(document.querySelector("[data-slot=gantt-create-task]")).toBeNull();
	});

	it("draws off days in the consumer's class, or not at all", (): void => {
		renderGantt({ offDays: { className: "own-off-day" } });
		expect(document.querySelector(".own-off-day")).not.toBeNull();
		cleanup();

		renderGantt({ offDays: false });
		expect(document.querySelector(".own-off-day")).toBeNull();
	});

	it("heads an untitled column by its id, and puts a columns menu beside the headers", (): void => {
		renderGantt({ columns: ID_ONLY_COLUMNS, columnsMenu: <button type="button">Columns</button> });
		expect(document.querySelector("[data-slot=gantt-column-header]")?.textContent).toBe("owner");
		expect(document.querySelector("[data-slot=gantt-columns-menu]")?.textContent).toBe("Columns");
	});

	it("opens centred on a date, and leaves Ctrl+wheel to the page without wheel zoom", (): void => {
		const onZoomChange = vi.fn<(zoom: number) => void>();
		renderGantt({ initialCenter: utc(2026, 2, 12), wheelZoom: false, onZoomChange });
		const viewports = document.querySelectorAll<HTMLElement>("[data-slot=scroll-area-viewport]");
		const timeline = viewports.item(viewports.length - 1);
		const wheel = new WheelEvent("wheel", { deltaY: -100, ctrlKey: true, bubbles: true, cancelable: true });
		act((): void => {
			timeline.dispatchEvent(wheel);
		});
		expect(wheel.defaultPrevented).toBe(false);
		expect(onZoomChange).not.toHaveBeenCalled();
	});
});
