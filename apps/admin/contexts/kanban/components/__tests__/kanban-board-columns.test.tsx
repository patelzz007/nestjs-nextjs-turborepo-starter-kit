// @vitest-environment jsdom
// The board's columns on their own: each header's count and work-in-progress badge (under, at and over its limit,
// with the subtasks named beside it), and each column's menu — add a card, move the column left or right (not past
// either end), set an execution column's WIP limit — offered only to those allowed. Inside a swimlane the headers
// are shared, so a column draws none.
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { ClientTestProviders } from "@workspace/client/testing/client-test-providers";
import type { KanbanPlanningColumn } from "@workspace/shared";
import { afterEach, describe, expect, it, vi } from "vitest";

import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";
import { ROUTES } from "@/lib/routes";

import { column, task } from "../../lib/__tests__/kanban-fixtures";
import { columnHeadingOf, KanbanBoardColumns, type KanbanBoardColumnsProps } from "../kanban-board-columns";

const TODO = "0199d0c0-0000-7000-8000-0000000009a1";
const DOING = "0199d0c0-0000-7000-8000-0000000009a2";
const DONE = "0199d0c0-0000-7000-8000-0000000009a3";

const STORY_A = task({ id: "0199d0c0-0000-7000-8000-0000000009b1", title: "Story A", columnId: TODO });
const STORY_B = task({ id: "0199d0c0-0000-7000-8000-0000000009b2", title: "Story B", columnId: DOING });
const TASK_C = task({ id: "0199d0c0-0000-7000-8000-0000000009b3", type: "TASK", title: "Task C", columnId: DOING });
const SUBTASK_D = task({ id: "0199d0c0-0000-7000-8000-0000000009b4", type: "SUBTASK", title: "Subtask D", columnId: DOING });
const SUBTASK_E = task({ id: "0199d0c0-0000-7000-8000-0000000009b5", type: "SUBTASK", title: "Subtask E", columnId: DONE });

/** To Do (under its limit of 3), Doing (over its limit of 1, with a subtask beside it), Done (no limit, one subtask). */
const COLUMNS = [
	{ ...column(TODO, "To Do", [STORY_A]), wipLimit: 3 },
	{ ...column(DOING, "Doing", [STORY_B, TASK_C, SUBTASK_D], "IN_PROGRESS"), wipLimit: 1 },
	column(DONE, "Done", [SUBTASK_E], "DONE"),
];

function columnsProps(fields: Partial<KanbanBoardColumnsProps> = {}): KanbanBoardColumnsProps {
	return {
		columns: COLUMNS.map(columnHeadingOf),
		value: { [TODO]: [STORY_A], [DOING]: [STORY_B, TASK_C, SUBTASK_D], [DONE]: [SUBTASK_E] },
		canDragTasks: true,
		canDragColumns: true,
		canCreateTasks: true,
		canManageColumns: true,
		taskHref: ROUTES.kanban.task,
		onValueChange: vi.fn(),
		onCommit: vi.fn(),
		onDragFinish: vi.fn(),
		onAddTask: vi.fn(),
		onMoveColumn: vi.fn(),
		onSetWipLimit: vi.fn(),
		...fields,
	};
}

function renderColumns(props: KanbanBoardColumnsProps): void {
	render(<KanbanBoardColumns {...props} />, { wrapper: ClientTestProviders });
}

function columnSection(title: string): HTMLElement {
	return screen.getByRole("region", { name: title });
}

function openMenu(title: string): void {
	fireEvent.click(screen.getByRole("button", { name: `${title} column actions` }));
}

/** An item of the menu opened last (a closed menu may still be leaving the page). */
function newestMenuItem(name: RegExp): HTMLElement {
	const menu = screen.getAllByRole("menu").at(-1);
	if (menu === undefined) {
		throw new Error("No menu is open");
	}
	return within(menu).getByRole("menuitem", { name });
}

describe("KanbanBoardColumns", () => {
	installJsdomUiShims();

	afterEach((): void => {
		cleanup();
	});

	it("counts each column's work against its limit, naming the subtasks beside it", () => {
		renderColumns(columnsProps());

		expect(within(columnSection("To Do")).getByText("1/3")).toBeTruthy();
		expect(within(columnSection("Doing")).getByText(/^2\/1/u)).toBeTruthy();
		expect(within(columnSection("Doing")).getByText(/\+1 subtask$/u)).toBeTruthy();
		expect(within(columnSection("Done")).getByText("+1 subtask")).toBeTruthy();
	});

	it("lifts a picked-up card into the drag overlay", async () => {
		renderColumns(columnsProps());
		expect(screen.getAllByText("Story B")).toHaveLength(1);
		const handle = screen.getByText("Story B").closest<HTMLElement>("[data-slot=kanban-item-handle]") ?? document.body;

		await act(async (): Promise<void> => {
			fireEvent.keyDown(handle, { key: " ", code: "Space" });
			await Promise.resolve();
		});

		expect(screen.getAllByText("Story B")).toHaveLength(2);
	});

	it("lifts a picked-up column into the drag overlay with its card count", async () => {
		renderColumns(columnsProps());

		await act(async (): Promise<void> => {
			fireEvent.keyDown(screen.getByRole("button", { name: "Drag Doing column" }), { key: " ", code: "Space" });
			await Promise.resolve();
		});

		expect(screen.getAllByRole("heading", { name: "Doing", hidden: true }).length).toBeGreaterThan(1);
		// The column's own sr-only count, and the overlay's visible one.
		expect(screen.getAllByText("3 items")).toHaveLength(2);
	});

	it("adds a card to a column from its header or its menu", () => {
		const props = columnsProps();
		renderColumns(props);

		fireEvent.click(screen.getByRole("button", { name: "Add task to To Do" }));
		openMenu("Doing");
		fireEvent.click(screen.getByRole("menuitem", { name: /Add task/u }));

		expect(props.onAddTask).toHaveBeenNthCalledWith(1, TODO);
		expect(props.onAddTask).toHaveBeenNthCalledWith(2, DOING);
	});

	it("moves a column left or right, but not past either end", () => {
		const props = columnsProps();
		renderColumns(props);

		openMenu("To Do");
		expect(newestMenuItem(/Move left/u).getAttribute("aria-disabled")).toBe("true");
		fireEvent.click(newestMenuItem(/Move right/u));
		openMenu("Done");
		expect(newestMenuItem(/Move right/u).getAttribute("aria-disabled")).toBe("true");
		fireEvent.click(newestMenuItem(/Move left/u));

		expect(props.onMoveColumn).toHaveBeenNthCalledWith(1, TODO, "right");
		expect(props.onMoveColumn).toHaveBeenNthCalledWith(2, DONE, "left");
	});

	it("sets an execution column's WIP limit", () => {
		const props = columnsProps();
		renderColumns(props);

		openMenu("Doing");
		fireEvent.click(screen.getByRole("menuitem", { name: /Set WIP limit/u }));

		expect(props.onSetWipLimit).toHaveBeenCalledWith(DOING);
	});

	it("offers a reader nothing to add, move or limit, and no grips", () => {
		renderColumns(columnsProps({ canCreateTasks: false, canDragColumns: false, canManageColumns: false }));

		expect(screen.queryByRole("button", { name: "Add task to To Do" })).toBeNull();
		expect(screen.queryByRole("button", { name: "Drag To Do column" })).toBeNull();
		openMenu("Doing");
		for (const name of [/Add task/u, /Move left/u, /Move right/u, /Set WIP limit/u]) {
			expect(screen.getByRole("menuitem", { name }).getAttribute("aria-disabled")).toBe("true");
		}
	});

	it("draws no headers inside a swimlane, and no WIP limit item on a planning column", () => {
		renderColumns(columnsProps({ showHeaders: false }));
		expect(screen.queryByRole("button", { name: "To Do column actions" })).toBeNull();
		expect(within(columnSection("Doing")).getByRole("link", { name: /Story B/u })).toBeTruthy();
		cleanup();

		const planning: KanbanPlanningColumn = { id: "0199d0c0-0000-7000-8000-0000000009c1", board: "PLANNING", title: "Ready", stage: "READY", version: 0, tasks: [] };
		renderColumns(columnsProps({ columns: [columnHeadingOf(planning)], value: { [planning.id]: [] } }));
		openMenu("Ready");
		expect(screen.queryByRole("menuitem", { name: /Set WIP limit/u })).toBeNull();
	});
});
