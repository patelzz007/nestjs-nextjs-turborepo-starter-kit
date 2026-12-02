// @vitest-environment jsdom
// The gantt's rows. A tree row's click and double-click reach the consumer, but a click on its own chrome (the
// chevron) is that control's. Rows centre their content when asked, take a consumer's label, and stay plain when the
// resource menu renders nothing. A drag-create draws its draft, with the time it covers, while the pointer moves, in
// either direction, and the draft leaves with the release.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { cancelActiveGanttGestures } from "../gantt-dnd";
import { Gantt, type GanttColumn } from "../gantt";
import type { GanttColumnContext } from "../gantt-store";
import type { GanttSlotDraft } from "../gantt-types";
import { GanttView } from "../gantt-view";
import { GanttTestProviders, stubGanttBrowserApis, TEST_CLOCK, TEST_EVENTS, TEST_RESOURCES, TEST_TIME_ZONE, utc } from "@workspace/ui/testing/gantt-testing";

const ROW_PX = 40;
const AXIS_RECT = DOMRect.fromRect({ x: 0, y: 0, width: 700, height: ROW_PX });

/** The axis and every row 700px wide; each track 40px tall. */
function stubLayout(): void {
	vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function layout(this: Element): DOMRect {
		if (this.hasAttribute("data-gantt-axis")) {
			return AXIS_RECT;
		}
		return DOMRect.fromRect({ x: 0, y: 0, width: 700, height: ROW_PX });
	});
}

beforeEach((): void => {
	stubGanttBrowserApis();
	stubLayout();
});

afterEach((): void => {
	cancelActiveGanttGestures();
	cleanup();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

type OnResource = (context: GanttColumnContext, event: React.MouseEvent<HTMLElement>) => void;

interface RowsProps {
	readonly onResourceClick?: OnResource;
	readonly onResourceDoubleClick?: OnResource;
	readonly onSelectSlot?: (slot: GanttSlotDraft) => void;
	readonly rowAlign?: "start" | "center";
	readonly columns?: readonly GanttColumn[];
}

function ownLabel(context: GanttColumnContext): React.ReactNode {
	return <span data-testid="own-label">{context.resource.title}!</span>;
}

function ownerOf(context: GanttColumnContext): React.ReactNode {
	return context.resource.id;
}

const OWNER_COLUMNS: readonly GanttColumn[] = [{ id: "owner", title: "Owner", align: "end", render: ownerOf }];

function noMenu(): React.ReactNode {
	return null;
}

function renderRows(props: RowsProps): void {
	render(
		<Gantt
			defaultEvents={TEST_EVENTS}
			resources={TEST_RESOURCES}
			defaultScale="week"
			defaultDate={utc(2026, 2, 10)}
			timeZone={TEST_TIME_ZONE}
			clock={TEST_CLOCK}
			infiniteScroll={false}
			dragCreate
			renderResourceLabel={ownLabel}
			renderResourceMenu={noMenu}
			{...props}>
			<GanttView />
		</Gantt>,
		{ wrapper: GanttTestProviders },
	);
}

function treeRow(id: string): HTMLElement {
	const row = document.querySelector<HTMLElement>(`[data-slot=gantt-row-group][data-gantt-row-id="${id}"]`);
	if (row === null) {
		throw new Error(`no tree row ${id}`);
	}
	return row;
}

function track(id: string): HTMLElement {
	const row = document.querySelector<HTMLElement>(`[data-gantt-row][data-gantt-resource="${id}"]`);
	if (row === null) {
		throw new Error(`no track ${id}`);
	}
	return row;
}

describe("gantt tree rows", (): void => {
	it("hands a row's clicks to the consumer, but not a click on its chevron", (): void => {
		const onResourceClick = vi.fn<OnResource>();
		const onResourceDoubleClick = vi.fn<OnResource>();
		renderRows({ onResourceClick, onResourceDoubleClick });

		act((): void => {
			fireEvent.click(treeRow("build"));
			fireEvent.doubleClick(treeRow("build"));
		});
		expect(onResourceClick).toHaveBeenCalledWith(expect.objectContaining({ isGroup: false }), expect.anything());
		expect(onResourceDoubleClick).toHaveBeenCalledTimes(1);

		const chevron = screen.getByRole("button", { name: "Design" });
		act((): void => {
			fireEvent.click(chevron);
			fireEvent.doubleClick(chevron);
		});
		expect(onResourceClick).toHaveBeenCalledTimes(1);
		expect(onResourceDoubleClick).toHaveBeenCalledTimes(1);
	});

	it("centres rows when asked, with the consumer's label and plain rows for an empty menu", (): void => {
		renderRows({ rowAlign: "center", columns: OWNER_COLUMNS });

		expect(screen.getAllByTestId("own-label").length).toBeGreaterThan(0);
		const cell = document.querySelector<HTMLElement>("[data-slot=gantt-tree-cell]");
		expect(cell?.className).toContain("items-center");
		expect(document.querySelector("[data-slot=gantt-tree-column-cell]")?.className).toContain("items-center");
	});
});

describe("gantt drag-create draft", (): void => {
	it("draws the draft with its time while the pointer moves, either way, and clears it on release", (): void => {
		const onSelectSlot = vi.fn<(slot: GanttSlotDraft) => void>();
		renderRows({ onSelectSlot });

		act((): void => {
			fireEvent.pointerDown(track("build"), { pointerId: 1, button: 0, clientX: 300, clientY: 20, pointerType: "mouse" });
		});
		act((): void => {
			fireEvent.pointerMove(window, { pointerId: 1, clientX: 500, clientY: 20 });
		});
		expect(document.querySelector("[data-slot=gantt-slot-draft]")).not.toBeNull();
		expect(document.querySelector("[data-slot=gantt-slot-draft-label]")?.textContent).not.toBe("");

		// Back past the start: the draft runs the other way.
		act((): void => {
			fireEvent.pointerMove(window, { pointerId: 1, clientX: 100, clientY: 20 });
		});
		expect(document.querySelector("[data-slot=gantt-slot-draft]")).not.toBeNull();

		act((): void => {
			fireEvent.pointerUp(window, { pointerId: 1, clientX: 100, clientY: 20 });
		});
		expect(document.querySelector("[data-slot=gantt-slot-draft]")).toBeNull();
		// Every row is stubbed at the same height here, so the slot lands on the first schedulable one.
		expect(onSelectSlot).toHaveBeenCalledTimes(1);
	});
});
