// @vitest-environment jsdom
// A tree row's grip is a keyboard path too: ArrowUp and ArrowDown move the row one place among its siblings, through
// the same proposal, refusal and announcement the drag uses, and hand the focus back to the moved row's grip. Other
// keys, and a step off either end, change nothing.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { GanttResource } from "@workspace/ui-kit-logic";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Gantt } from "../gantt";
import type { GanttResourceReorder } from "../gantt-types";
import { GanttView } from "../gantt-view";
import { GanttTestProviders, stubGanttBrowserApis, TEST_CLOCK, TEST_EVENTS, TEST_RESOURCES, TEST_TIME_ZONE, utc } from "@workspace/ui/testing/gantt-testing";

beforeEach((): void => {
	stubGanttBrowserApis();
});

afterEach((): void => {
	cleanup();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

interface BoardProps {
	readonly onReorder: (proposal: GanttResourceReorder) => void;
	readonly onReject: (proposal: GanttResourceReorder) => void;
	readonly canReorder?: (proposal: GanttResourceReorder) => boolean;
}

/** A gantt that applies every reorder it is handed, as an app would. */
function Board({ onReorder, onReject, canReorder }: BoardProps): React.JSX.Element {
	const [resources, setResources] = React.useState<readonly GanttResource[]>(TEST_RESOURCES);
	const handleReorder = React.useCallback(
		(proposal: GanttResourceReorder): undefined => {
			onReorder(proposal);
			setResources(proposal.resources);
			return undefined;
		},
		[onReorder],
	);
	return (
		<Gantt
			defaultEvents={TEST_EVENTS}
			resources={resources}
			defaultScale="week"
			defaultDate={utc(2026, 2, 10)}
			timeZone={TEST_TIME_ZONE}
			clock={TEST_CLOCK}
			infiniteScroll={false}
			onResourceReorder={handleReorder}
			onResourceReorderReject={onReject}
			canReorderResource={canReorder}>
			<GanttView />
		</Gantt>
	);
}

function gripOf(title: string): HTMLElement {
	const row = screen.getByRole("treeitem", { name: title });
	const grip = row.querySelector<HTMLElement>("[data-slot=gantt-row-grip]");
	if (grip === null) {
		throw new Error(`no grip on ${title}`);
	}
	return grip;
}

function refuseEveryMove(): boolean {
	return false;
}

function rowOrder(): readonly (string | null)[] {
	return screen.getAllByRole("treeitem").map((row: HTMLElement): string | null => row.getAttribute("aria-label"));
}

describe("the tree row grip's keyboard path", (): void => {
	it("moves a row down among its siblings, announces it and keeps the focus on its grip", (): void => {
		const onReorder = vi.fn<(proposal: GanttResourceReorder) => void>();
		render(<Board onReorder={onReorder} onReject={vi.fn<(proposal: GanttResourceReorder) => void>()} />, { wrapper: GanttTestProviders });
		const grip = gripOf("Wireframes");
		expect(grip.getAttribute("aria-keyshortcuts")).toBe("ArrowUp ArrowDown");

		act((): void => {
			fireEvent.keyDown(grip, { key: "ArrowDown" });
		});

		expect(onReorder).toHaveBeenCalledWith(expect.objectContaining({ resourceId: "wireframes", parentId: "design", index: 1 }));
		expect(rowOrder()).toEqual(["Design", "Visuals", "Wireframes", "Build"]);
		expect(document.activeElement).toBe(gripOf("Wireframes"));
		expect(document.querySelector("[data-slot=gantt-announcer]")?.textContent).toContain("Wireframes");
	});

	it("moves a root row up past its sibling's whole group", (): void => {
		const onReorder = vi.fn<(proposal: GanttResourceReorder) => void>();
		render(<Board onReorder={onReorder} onReject={vi.fn<(proposal: GanttResourceReorder) => void>()} />, { wrapper: GanttTestProviders });

		act((): void => {
			fireEvent.keyDown(gripOf("Build"), { key: "ArrowUp" });
		});

		expect(rowOrder()).toEqual(["Build", "Design", "Wireframes", "Visuals"]);
	});

	it("ignores other keys and a step off the end of the siblings", (): void => {
		const onReorder = vi.fn<(proposal: GanttResourceReorder) => void>();
		render(<Board onReorder={onReorder} onReject={vi.fn<(proposal: GanttResourceReorder) => void>()} />, { wrapper: GanttTestProviders });

		fireEvent.keyDown(gripOf("Wireframes"), { key: "ArrowLeft" });
		fireEvent.keyDown(gripOf("Wireframes"), { key: "ArrowUp" });
		fireEvent.keyDown(gripOf("Build"), { key: "ArrowDown" });

		expect(onReorder).not.toHaveBeenCalled();
		expect(rowOrder()).toEqual(["Design", "Wireframes", "Visuals", "Build"]);
	});

	it("hands a refused step to onResourceReorderReject and leaves the order alone", (): void => {
		const onReorder = vi.fn<(proposal: GanttResourceReorder) => void>();
		const onReject = vi.fn<(proposal: GanttResourceReorder) => void>();
		render(<Board onReorder={onReorder} onReject={onReject} canReorder={refuseEveryMove} />, { wrapper: GanttTestProviders });

		fireEvent.keyDown(gripOf("Visuals"), { key: "ArrowUp" });

		expect(onReject).toHaveBeenCalledWith(expect.objectContaining({ resourceId: "visuals", index: 0 }));
		expect(onReorder).not.toHaveBeenCalled();
		expect(rowOrder()).toEqual(["Design", "Wireframes", "Visuals", "Build"]);
	});
});
