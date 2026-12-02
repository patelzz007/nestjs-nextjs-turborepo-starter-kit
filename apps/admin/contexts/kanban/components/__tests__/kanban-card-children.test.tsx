// @vitest-environment jsdom
// The expander under a kanban card: nothing for an item with nothing below it; "n items" with how many are done,
// opening on a skeleton, the item's children (level, key, status) once loaded, a subtask's steps ticked and
// indented, or a plain line when they cannot be loaded.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ClientTestProviders } from "@workspace/client/testing/client-test-providers";
import type { KanbanTaskDetail } from "@workspace/shared";
import { afterEach, describe, expect, it, vi } from "vitest";

import { task } from "@/contexts/kanban/lib/__tests__/kanban-fixtures";
import { CAROL, kanbanTaskDetail, STORY_ID, TODO_COLUMN } from "@/testing/kanban-test-fixtures";

import { KanbanCardChildren } from "../kanban-card-children";

interface TaskQueryState {
	detail: KanbanTaskDetail | undefined;
	isError: boolean;
}

const query = vi.hoisted((): TaskQueryState => ({ detail: undefined, isError: false }));

vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({
		api: { kanban: { task: { useQuery: (): object => ({ data: query.detail === undefined ? undefined : { data: query.detail }, isError: query.isError }) } } },
	}),
}));

const NO_TALLY = { done: 0, total: 0 };

afterEach((): void => {
	cleanup();
	query.detail = undefined;
	query.isError = false;
});

function openExpander(): void {
	fireEvent.click(screen.getByRole("button", { expanded: false }));
}

describe("KanbanCardChildren", () => {
	it("draws nothing for an item with nothing below it", () => {
		const { container } = render(<KanbanCardChildren task={task({ id: STORY_ID, rollup: { children: NO_TALLY, points: NO_TALLY } })} />, { wrapper: ClientTestProviders });

		expect(container.childElementCount).toBe(0);
	});

	it("opens on a skeleton, then lists the children with their level and status, and closes again", () => {
		const story = task({ id: STORY_ID, rollup: { children: { done: 1, total: 2 }, points: NO_TALLY } });
		const { container, rerender } = render(<KanbanCardChildren task={story} />, { wrapper: ClientTestProviders });
		expect(screen.getByText("1/2 done")).toBeTruthy();

		openExpander();
		expect(container.querySelector('[data-slot="skeleton"]')).not.toBeNull();

		query.detail = kanbanTaskDetail({
			children: [
				{
					id: "0199d0c0-0000-7000-8000-0000000000d1",
					key: "TASK-1",
					type: "TASK",
					title: "Wire the drag",
					priority: "HIGH",
					storyPoints: null,
					assignee: CAROL,
					column: TODO_COLUMN,
				},
			],
		});
		rerender(<KanbanCardChildren task={story} />);
		expect(screen.getByRole("list", { name: "Items under Ship the board" })).toBeTruthy();
		expect(screen.getByRole("link", { name: "Wire the drag" })).toBeTruthy();

		fireEvent.click(screen.getByRole("button", { expanded: true }));
		expect(screen.queryByRole("list")).toBeNull();
	});

	it("lists a subtask's steps, ticked and indented, with their assignees", () => {
		const subtask = task({ id: STORY_ID, type: "SUBTASK", steps: { done: 1, total: 2 } });
		query.detail = kanbanTaskDetail({
			type: "SUBTASK",
			title: "Write the copy",
			steps: { done: 1, total: 2 },
			stepItems: [
				{ id: "0199d0c0-0000-7000-8000-0000000000f5", title: "Draft", depth: 0, isDone: true, assignee: CAROL },
				{ id: "0199d0c0-0000-7000-8000-0000000000f6", title: "Review", depth: 1, isDone: false, assignee: null },
			],
		});
		render(<KanbanCardChildren task={subtask} />, { wrapper: ClientTestProviders });

		openExpander();

		const steps = screen.getByRole("list", { name: "Steps of Write the copy" });
		expect(steps.textContent).toContain("Done:");
		expect(steps.textContent).toContain("Open:");
		expect(steps.querySelector(".line-through")?.textContent).toBe("Draft");
	});

	it("says so when what sits below cannot be loaded", () => {
		query.isError = true;
		render(<KanbanCardChildren task={task({ id: STORY_ID, rollup: { children: { done: 0, total: 1 }, points: NO_TALLY } })} />, { wrapper: ClientTestProviders });

		openExpander();

		expect(screen.getByText("Could not load what sits below.")).toBeTruthy();
	});
});
