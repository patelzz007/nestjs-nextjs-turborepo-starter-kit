// @vitest-environment jsdom
// A card's own actions. A task with one subtask says "1 subtask", and its badge hides the board's subtask cards
// when they are shown. The ⋯ menu moves the item under another parent, or sends it to another column of the board.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { KanbanTask } from "@workspace/shared";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, describe, expect, it, vi } from "vitest";

import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

import { DOING_ID, task, TODO_ID } from "../../lib/__tests__/kanban-fixtures";
import type { KanbanStatusColumn } from "../kanban-task-badges";
import { KanbanTaskCard } from "../kanban-task-card";

const TODO: KanbanStatusColumn = { board: "EXECUTION", state: "TODO", title: "To do" };
const CARD: KanbanTask = task({ id: "card-1", title: "Ship the board", type: "TASK", rollup: { children: { done: 0, total: 1 }, points: { done: 0, total: 0 } } });

afterEach((): void => {
	cleanup();
});

function pick(item: HTMLElement): void {
	act((): void => {
		fireEvent.pointerDown(item, { pointerType: "mouse" });
		fireEvent.click(item);
	});
}

function openMenu(): void {
	act((): void => {
		fireEvent.click(screen.getByRole("button", { name: "Actions for Ship the board" }));
	});
}

describe("KanbanTaskCard actions", () => {
	installJsdomUiShims();

	it("says one subtask in the singular, and hides the shown subtask cards from its badge", () => {
		const onToggleSubtasks = vi.fn<() => void>();
		render(<KanbanTaskCard task={CARD} column={TODO} href="/kanban/tasks/card-1" actions={{ onToggleSubtasks, subtasksShown: true }} />, { wrapper: UiKitTestProviders });

		const badge = screen.getByRole("button", { name: /1 subtask · 0 done/u });
		expect(badge.getAttribute("title")).toBe("Hide subtask cards");
		expect(badge.getAttribute("aria-pressed")).toBe("true");
		fireEvent.click(badge);
		expect(onToggleSubtasks).toHaveBeenCalledTimes(1);
	});

	it("moves the item under another parent, and to another column, from its menu", () => {
		const onMoveTo = vi.fn<(moved: KanbanTask) => void>();
		const onMoveToColumn = vi.fn<(moved: KanbanTask, columnId: string) => void>();
		render(
			<KanbanTaskCard
				task={CARD}
				column={TODO}
				href="/kanban/tasks/card-1"
				actions={{
					onMoveTo,
					onMoveToColumn,
					destinations: [
						{ id: TODO_ID, title: "To do" },
						{ id: DOING_ID, title: "Doing" },
					],
				}}
			/>,
			{ wrapper: UiKitTestProviders },
		);

		openMenu();
		pick(screen.getByRole("menuitem", { name: "Move to…" }));
		expect(onMoveTo).toHaveBeenCalledWith(CARD);

		openMenu();
		act((): void => {
			fireEvent.click(screen.getByRole("menuitem", { name: "Move to column" }));
		});
		// The card's own column is not offered.
		expect(screen.queryByRole("menuitem", { name: "To do" })).toBeNull();
		pick(screen.getByRole("menuitem", { name: "Doing" }));
		expect(onMoveToColumn).toHaveBeenCalledWith(CARD, DOING_ID);
	});
});
