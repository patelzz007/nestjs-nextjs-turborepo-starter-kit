// @vitest-environment jsdom
// The Hierarchy view on its own: both boards folded into one tree (an epic, its feature, a story, its task and a
// subtask with steps), opened level by level, all at once or not at all; a subtask's steps loaded when it opens; a
// filter that opens every match; and the loading, failed and empty boards.
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { ClientTestProviders } from "@workspace/client/testing/client-test-providers";
import type { KanbanColumn, KanbanPlanningColumn, KanbanTaskDetail } from "@workspace/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { kanbanTaskDetail } from "@/testing/kanban-test-fixtures";

import type { KanbanTaskFilters } from "../../lib/kanban-board-model";
import { column, task } from "../../lib/__tests__/kanban-fixtures";
import { KanbanHierarchyView } from "../kanban-hierarchy-view";

interface BoardAnswer {
	readonly data: { readonly data: { readonly columns: readonly KanbanColumn[] } } | undefined;
	readonly isError: boolean;
	readonly refetch: () => Promise<void>;
}

interface TaskAnswer {
	readonly data: { readonly data: KanbanTaskDetail } | undefined;
	readonly isError: boolean;
}

const refetch = vi.fn<() => Promise<void>>();

/** What each query answers in the current test. */
let planningAnswer: BoardAnswer;
let executionAnswer: BoardAnswer;
let taskAnswer: TaskAnswer;

function boardAnswer({ board }: { readonly board: string }): BoardAnswer {
	return board === "PLANNING" ? planningAnswer : executionAnswer;
}

function stepsAnswer(): TaskAnswer {
	return taskAnswer;
}

vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({ api: { kanban: { board: { useQuery: boardAnswer }, task: { useQuery: stepsAnswer } } } }),
}));

const NO_FILTERS: KanbanTaskFilters = { search: undefined, priority: undefined, team: undefined, type: undefined };

const EPIC = task({
	id: "0199d0c0-0000-7000-8000-0000000001e1",
	key: "EPIC-1",
	type: "EPIC",
	title: "Loyalty",
	rollup: { children: { done: 0, total: 1 }, points: { done: 3, total: 6 } },
});
const FEATURE = task({ id: "0199d0c0-0000-7000-8000-0000000001f1", key: "FEATURE-1", type: "FEATURE", title: "Staff boards", parentId: EPIC.id });
const STORY = task({
	id: "0199d0c0-0000-7000-8000-0000000001a1",
	key: "STORY-1",
	title: "Ship the board",
	parentId: FEATURE.id,
	storyPoints: 5,
	isBlocked: true,
	dueAt: kanbanTaskDetail().dueAt,
	rollup: { children: { done: 0, total: 1 }, points: { done: 0, total: 0 } },
});
const TASK = task({ id: "0199d0c0-0000-7000-8000-0000000001b1", key: "TASK-1", type: "TASK", title: "Wire the drag", parentId: STORY.id });
const SUBTASK = task({ id: "0199d0c0-0000-7000-8000-0000000001c1", key: "SUB-1", type: "SUBTASK", title: "Drop target", parentId: TASK.id, steps: { done: 1, total: 2 } });
/** A blocked item already done: its block no longer matters. */
const DONE_TASK = task({
	id: "0199d0c0-0000-7000-8000-0000000001d1",
	key: "TASK-2",
	type: "TASK",
	title: "Old chore",
	isBlocked: true,
	columnId: "0199d0c0-0000-7000-8000-0000000000a3",
});

const PLANNING: KanbanPlanningColumn = { id: "0199d0c0-0000-7000-8000-0000000000c9", board: "PLANNING", title: "Ready", stage: "READY", version: 0, tasks: [EPIC, FEATURE] };
const PLANNING_COLUMNS: readonly KanbanColumn[] = [PLANNING];
const EXECUTION_COLUMNS: readonly KanbanColumn[] = [
	column("0199d0c0-0000-7000-8000-0000000000a1", "To Do", [STORY, TASK, SUBTASK]),
	column("0199d0c0-0000-7000-8000-0000000000a3", "Done", [DONE_TASK], "DONE"),
];

const STEPS = kanbanTaskDetail({
	id: SUBTASK.id,
	type: "SUBTASK",
	stepItems: [
		{
			id: "0199d0c0-0000-7000-8000-0000000002a1",
			title: "Measure the column",
			isDone: true,
			depth: 0,
			assignee: { id: "0199d0c0-0000-7000-8000-000000000001", name: "Carol White" },
		},
		{ id: "0199d0c0-0000-7000-8000-0000000002a2", title: "Highlight the slot", isDone: false, depth: 1, assignee: null },
	],
});

function loaded(columns: readonly KanbanColumn[]): BoardAnswer {
	return { data: { data: { columns } }, isError: false, refetch };
}

function renderView(filters: KanbanTaskFilters = NO_FILTERS): void {
	render(<KanbanHierarchyView filters={filters} />, { wrapper: ClientTestProviders });
}

function tree(): HTMLElement {
	return screen.getByRole("table", { name: "Hierarchy" });
}

beforeEach((): void => {
	refetch.mockResolvedValue(undefined);
	planningAnswer = loaded(PLANNING_COLUMNS);
	executionAnswer = loaded(EXECUTION_COLUMNS);
	taskAnswer = { data: { data: STEPS }, isError: false };
});

afterEach((): void => {
	cleanup();
	vi.clearAllMocks();
});

describe("KanbanHierarchyView", () => {
	it("draws skeleton rows while either board loads", () => {
		executionAnswer = { data: undefined, isError: false, refetch };
		const { container } = render(<KanbanHierarchyView filters={NO_FILTERS} />, { wrapper: ClientTestProviders });

		expect(screen.queryByRole("table")).toBeNull();
		expect(container.querySelector("[aria-hidden]")).not.toBeNull();
	});

	it("says when a board failed to load, and asks both again", () => {
		planningAnswer = { data: undefined, isError: true, refetch };
		renderView();

		expect(within(screen.getByRole("alert")).getByText("Could not load the boards.")).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "Try again" }));
		expect(refetch).toHaveBeenCalledTimes(2);
	});

	it("says when both boards are empty, or when a filter matches nothing", () => {
		planningAnswer = loaded([]);
		executionAnswer = loaded([]);
		renderView();
		expect(screen.getByText("Nothing on either board yet.")).toBeTruthy();
		cleanup();

		renderView({ ...NO_FILTERS, search: "zzz" });
		expect(screen.getByText("No items match. Clear a filter to see more.")).toBeTruthy();
	});

	it("opens the top level, then each level on request, down to a subtask's steps", () => {
		renderView();

		expect(screen.getByText("6 items")).toBeTruthy();
		// The epic is open, so its feature shows; the feature is closed, so the story does not.
		expect(within(tree()).getByRole("link", { name: "Staff boards" })).toBeTruthy();
		expect(within(tree()).queryByRole("link", { name: "Ship the board" })).toBeNull();
		expect(within(tree()).getByLabelText("Loyalty: 50% done")).toBeTruthy();

		fireEvent.click(screen.getByRole("button", { name: "Expand Staff boards" }));
		fireEvent.click(screen.getByRole("button", { name: "Expand Ship the board" }));
		fireEvent.click(screen.getByRole("button", { name: "Expand Wire the drag" }));
		fireEvent.click(screen.getByRole("button", { name: "Expand Drop target" }));

		// The story is blocked by an unfinished item; the done task's block is not shown.
		expect(within(tree()).getAllByRole("img", { name: "Blocked" })).toHaveLength(1);
		expect(within(tree()).getByText("5 pts")).toBeTruthy();
		expect(within(tree()).getByText("Measure the column")).toBeTruthy();
		expect(within(tree()).getByText("Highlight the slot")).toBeTruthy();
		expect(within(tree()).getByText("2 steps")).toBeTruthy();

		fireEvent.click(screen.getByRole("button", { name: "Collapse Loyalty" }));
		expect(within(tree()).queryByRole("link", { name: "Staff boards" })).toBeNull();
	});

	it("opens and closes every level at once", () => {
		renderView();

		fireEvent.click(screen.getByRole("button", { name: /Expand all/u }));
		expect(within(tree()).getByRole("link", { name: "Drop target" })).toBeTruthy();
		// Closing one row of a fully open tree keeps every other row open.
		fireEvent.click(screen.getByRole("button", { name: "Collapse Wire the drag" }));
		expect(within(tree()).queryByRole("link", { name: "Drop target" })).toBeNull();
		expect(within(tree()).getByRole("link", { name: "Ship the board" })).toBeTruthy();

		fireEvent.click(screen.getByRole("button", { name: /Collapse all/u }));
		expect(within(tree()).queryByRole("link", { name: "Staff boards" })).toBeNull();
	});

	it("opens every match of a filter, with the path down to it", () => {
		renderView({ ...NO_FILTERS, search: "Drop target" });

		expect(within(tree()).getByRole("link", { name: "Drop target" })).toBeTruthy();
		expect(within(tree()).getByRole("link", { name: "Loyalty" })).toBeTruthy();
		expect(within(tree()).queryByRole("link", { name: "Old chore" })).toBeNull();
	});

	it("says when a subtask's steps could not be loaded, and shows a placeholder while they load", () => {
		// A filter opens every row, the matching subtask included, so its steps are asked for at once.
		taskAnswer = { data: undefined, isError: true };
		renderView({ ...NO_FILTERS, search: "Drop target" });
		expect(within(tree()).getByText("Could not load the steps.")).toBeTruthy();
		cleanup();

		taskAnswer = { data: undefined, isError: false };
		renderView({ ...NO_FILTERS, search: "Drop target" });
		expect(within(tree()).queryByText("Could not load the steps.")).toBeNull();
	});
});
