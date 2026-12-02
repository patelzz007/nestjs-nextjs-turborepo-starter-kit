// @vitest-environment jsdom
// A bar's other faces: the hover tooltip (with its planned window, and hidden while a drag runs), a consumer's
// right-click menu, the repeat icon of a recurring bar, a double-click, a click that follows a drag (no select), and a
// server render (no clock, nothing past).
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import * as React from "react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ContextMenuItem } from "@workspace/ui/components/context-menu";
import { Gantt, type GanttRenderEventProps } from "../gantt";
import { cancelActiveGanttGestures } from "../gantt-dnd";
import type { GanttEvent, GanttOccurrence } from "../gantt-types";
import { GanttView } from "../gantt-view";
import { GanttTestProviders, stubGanttBrowserApis, TEST_CLOCK, TEST_TIME_ZONE, utc } from "@workspace/ui/testing/gantt-testing";

const PLANNED: GanttEvent = {
	id: "p",
	title: "Planned",
	start: utc(2026, 2, 9),
	end: utc(2026, 2, 11),
	allDay: true,
	resourceId: "r",
	baselineStart: utc(2026, 2, 8),
	baselineEnd: utc(2026, 2, 10),
};
const REPEATING: GanttEvent = {
	id: "w",
	title: "Standup",
	start: new Date(Date.UTC(2026, 2, 9, 9)),
	end: new Date(Date.UTC(2026, 2, 9, 10)),
	resourceId: "s",
	recurrence: { freq: "daily", count: 3 },
};
const TOOLTIP_WAIT_MS = 1500;
const AXIS_RECT = DOMRect.fromRect({ x: 0, y: 0, width: 700, height: 32 });

interface HarnessProps {
	readonly onEventClick?: (occurrence: GanttOccurrence) => void;
	readonly onEventDoubleClick?: (occurrence: GanttOccurrence) => void;
	readonly renderEventMenu?: (props: GanttRenderEventProps) => React.ReactNode;
}

function Harness(props: HarnessProps): React.JSX.Element {
	return (
		<Gantt
			defaultEvents={[PLANNED, REPEATING]}
			resources={[
				{ id: "r", title: "Row R" },
				{ id: "s", title: "Row S" },
			]}
			defaultScale="week"
			defaultDate={utc(2026, 2, 10)}
			timeZone={TEST_TIME_ZONE}
			clock={TEST_CLOCK}
			infiniteScroll={false}
			{...props}>
			<GanttView />
		</Gantt>
	);
}

beforeEach((): void => {
	stubGanttBrowserApis();
	vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function layout(this: Element): DOMRect {
		return this.hasAttribute("data-gantt-axis") ? AXIS_RECT : DOMRect.fromRect({ x: 0, y: 0, width: 700, height: 40 });
	});
});

afterEach((): void => {
	cancelActiveGanttGestures();
	cleanup();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

function plannedBar(): HTMLElement {
	return screen.getByRole("button", { name: /Planned/u });
}

/** A mouse coming to rest on `element`: React derives pointer-enter from pointer-over; the tooltip opens on mouse-enter. */
function hover(element: HTMLElement): void {
	fireEvent.pointerOver(element, { pointerType: "mouse" });
	fireEvent.mouseEnter(element);
	fireEvent.mouseMove(element);
}

function tooltipContent(): Element | null {
	return document.querySelector("[data-slot=tooltip-content]");
}

function menu(): React.ReactNode {
	return <ContextMenuItem>Open task</ContextMenuItem>;
}

describe("gantt bar interactions", (): void => {
	it("shows the planned window in its hover tooltip, and hides the tooltip while a drag runs", async (): Promise<void> => {
		render(<Harness />, { wrapper: GanttTestProviders });

		hover(plannedBar());
		await waitFor(
			(): void => {
				expect(tooltipContent()?.textContent).toMatch(/Planned/u);
			},
			{ timeout: TOOLTIP_WAIT_MS },
		);

		act((): void => {
			fireEvent.pointerDown(plannedBar(), { pointerId: 1, button: 0, clientX: 150, clientY: 20, pointerType: "mouse" });
			fireEvent.pointerMove(window, { pointerId: 1, clientX: 300, clientY: 20 });
		});
		await waitFor((): void => {
			expect(tooltipContent()).toBeNull();
		});
		act((): void => {
			fireEvent.pointerUp(window, { pointerId: 1, clientX: 300, clientY: 20 });
		});
	});

	it("shows only the title and time in the tooltip of a bar without a plan", async (): Promise<void> => {
		render(<Harness />, { wrapper: GanttTestProviders });
		const [standup] = screen.getAllByRole("button", { name: /Standup/u });

		hover(standup ?? plannedBar());
		await waitFor(
			(): void => {
				const text = document.querySelector("[data-slot=tooltip-content]")?.textContent ?? "";
				expect(text).toMatch(/Standup/u);
				expect(text).not.toMatch(/Plan/u);
			},
			{ timeout: TOOLTIP_WAIT_MS },
		);
	});

	it("opens a consumer's menu on right click", async (): Promise<void> => {
		render(<Harness renderEventMenu={menu} />, { wrapper: GanttTestProviders });

		fireEvent.contextMenu(plannedBar());

		expect(await screen.findByRole("menuitem", { name: "Open task" })).toBeDefined();
	});

	it("marks a recurring bar, reports a double-click, and selects nothing on the click that ends a drag", (): void => {
		const onEventClick = vi.fn<(occurrence: GanttOccurrence) => void>();
		const onEventDoubleClick = vi.fn<(occurrence: GanttOccurrence) => void>();
		render(<Harness onEventClick={onEventClick} onEventDoubleClick={onEventDoubleClick} />, { wrapper: GanttTestProviders });

		const [standup] = screen.getAllByRole("button", { name: /Standup/u });
		expect(standup?.closest("[data-recurring]")).not.toBeNull();

		fireEvent.doubleClick(plannedBar());
		expect(onEventDoubleClick).toHaveBeenCalledOnce();

		act((): void => {
			fireEvent.pointerDown(plannedBar(), { pointerId: 2, button: 0, clientX: 150, clientY: 20, pointerType: "mouse" });
			fireEvent.pointerMove(window, { pointerId: 2, clientX: 300, clientY: 20 });
			fireEvent.pointerUp(window, { pointerId: 2, clientX: 300, clientY: 20 });
		});
		fireEvent.click(plannedBar());
		expect(onEventClick).not.toHaveBeenCalled();
	});

	it("renders on a server with no clock running", (): void => {
		const html = renderToString(
			<GanttTestProviders>
				<Harness />
			</GanttTestProviders>,
		);

		expect(html).toContain("Planned");
	});
});
