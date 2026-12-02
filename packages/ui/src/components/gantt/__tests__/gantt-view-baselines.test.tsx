// @vitest-environment jsdom
// Planned windows behind the timeline. A row's own baseline draws as a band behind its lanes and an event's as a
// ghost behind its bar; equal instants draw a planned milestone as a diamond; each carries how the work compares to
// the plan. A consumer can draw either one itself, and switching baselines off draws neither.
import { cleanup, render } from "@testing-library/react";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Gantt, type GanttBaselineProps, type GanttRowBaselineProps } from "../gantt";
import type { GanttEvent, GanttResource } from "../gantt-types";
import { GanttView } from "../gantt-view";
import { GanttTestProviders, stubGanttBrowserApis, TEST_CLOCK, TEST_TIME_ZONE, utc } from "@workspace/ui/testing/gantt-testing";

/** One planned window, one planned milestone, and a row with neither. */
const RESOURCES: readonly GanttResource[] = [
	{ id: "design", title: "Design", baselineStart: utc(2026, 2, 9), baselineEnd: utc(2026, 2, 11) },
	{ id: "launch", title: "Launch", baselineStart: utc(2026, 2, 12), baselineEnd: utc(2026, 2, 12) },
	{ id: "ops", title: "Ops" },
];

/** Design runs past its plan; the launch event's own plan is a milestone. */
const EVENTS: readonly GanttEvent[] = [
	{
		id: "wireframes",
		title: "Wireframes",
		start: utc(2026, 2, 9),
		end: utc(2026, 2, 13),
		allDay: true,
		resourceId: "design",
		baselineStart: utc(2026, 2, 9),
		baselineEnd: utc(2026, 2, 11),
	},
	{ id: "go-live", title: "Go live", start: utc(2026, 2, 12), end: utc(2026, 2, 12), resourceId: "launch", baselineStart: utc(2026, 2, 11), baselineEnd: utc(2026, 2, 11) },
];

interface BaselineGanttProps {
	readonly baselineBars?: boolean;
	readonly renderBaseline?: (props: GanttBaselineProps) => React.ReactNode;
	readonly renderRowBaseline?: (props: GanttRowBaselineProps) => React.ReactNode;
}

function renderGantt(props: BaselineGanttProps = {}): void {
	render(
		<Gantt
			events={EVENTS}
			resources={RESOURCES}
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

function slots(slot: string): HTMLElement[] {
	return Array.from(document.querySelectorAll<HTMLElement>(`[data-slot=${slot}]`));
}

function eventBaseline({ event, milestone, variance }: GanttBaselineProps): React.ReactNode {
	return <i data-testid="event-plan">{`${event.title}:${milestone ? "milestone" : "window"}:${variance}`}</i>;
}

function rowBaseline({ resource, milestone }: GanttRowBaselineProps): React.ReactNode {
	return <i data-testid="row-plan">{`${resource.title}:${milestone ? "milestone" : "window"}`}</i>;
}

beforeEach((): void => {
	stubGanttBrowserApis();
});

afterEach((): void => {
	cleanup();
	vi.unstubAllGlobals();
});

describe("GanttView baselines", (): void => {
	it("draws row bands and event ghosts, a planned milestone as a diamond, each with its variance", (): void => {
		renderGantt();

		const rows = slots("gantt-row-baseline");
		expect(rows).toHaveLength(2);
		expect(rows.filter((row: HTMLElement): boolean => row.hasAttribute("data-milestone"))).toHaveLength(1);
		expect(rows.some((row: HTMLElement): boolean => row.getAttribute("data-variance") === "late")).toBe(true);

		const ghosts = slots("gantt-baseline");
		expect(ghosts).toHaveLength(2);
		expect(ghosts.filter((ghost: HTMLElement): boolean => ghost.hasAttribute("data-milestone"))).toHaveLength(1);
	});

	it("lets a consumer draw both kinds", (): void => {
		renderGantt({ renderBaseline: eventBaseline, renderRowBaseline: rowBaseline });

		const plans = Array.from(document.querySelectorAll("[data-testid=event-plan]"), (node: Element): string => node.textContent);
		expect(plans).toEqual(expect.arrayContaining(["Wireframes:window:late", "Go live:milestone:late"]));
		const rows = Array.from(document.querySelectorAll("[data-testid=row-plan]"), (node: Element): string => node.textContent);
		expect(rows).toEqual(expect.arrayContaining(["Design:window", "Launch:milestone"]));
	});

	it("draws no plans with baselines switched off", (): void => {
		renderGantt({ baselineBars: false });

		expect(slots("gantt-row-baseline")).toHaveLength(0);
		expect(slots("gantt-baseline")).toHaveLength(0);
	});
});
