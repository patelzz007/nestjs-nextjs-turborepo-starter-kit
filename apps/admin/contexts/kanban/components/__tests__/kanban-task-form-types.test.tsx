// @vitest-environment jsdom
// The item form's fields follow its type: a task or a subtask follows its story's dates (and takes progress, not an
// estimate), an epic has no parent and its own dates, and the save button says it is saving while it saves. While
// the people and items load, the pickers simply offer nothing.
import { cleanup, render, screen } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, describe, expect, it, vi } from "vitest";

import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

import { column, TODO_ID } from "../../lib/__tests__/kanban-fixtures";
import { emptyTaskFormValues } from "../../lib/kanban-task-form";
import { columnHeadingOf } from "../kanban-board-columns";
import { KanbanTaskForm } from "../kanban-task-form";

vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({
		api: {
			kanban: {
				people: { useQuery: (): object => ({ data: undefined }) },
				items: { useQuery: (): object => ({ data: undefined, isFetching: false, isError: false }) },
			},
		},
	}),
}));

const COLUMNS = [columnHeadingOf(column(TODO_ID, "To do", []))];

afterEach((): void => {
	cleanup();
});

function renderForm(type: "TASK" | "SUBTASK" | "EPIC", isPending = false): void {
	render(
		<KanbanTaskForm
			initialValues={emptyTaskFormValues({ columnId: TODO_ID, type })}
			columns={COLUMNS}
			types={["EPIC", "FEATURE", "STORY", "TASK", "SUBTASK"]}
			submitLabel="Create item"
			isPending={isPending}
			onSubmit={vi.fn()}
			onCancel={vi.fn()}
		/>,
		{ wrapper: UiKitTestProviders },
	);
}

describe("KanbanTaskForm by type", () => {
	installJsdomUiShims();

	it("has a task and a subtask follow their story's dates, and take progress", () => {
		renderForm("TASK");
		expect(screen.getByText(/A task follows its story/u)).toBeTruthy();
		expect(screen.getByLabelText("Progress (%)")).toBeTruthy();
		cleanup();

		renderForm("SUBTASK");
		expect(screen.getByText(/A subtask follows its story/u)).toBeTruthy();
	});

	it("gives an epic its own dates and no parent", () => {
		renderForm("EPIC");

		expect(screen.getByLabelText("Start date")).toBeTruthy();
		expect(screen.queryByText(/follows its story/u)).toBeNull();
	});

	it("says it is saving while it saves", () => {
		renderForm("EPIC", true);

		expect(screen.getByRole("button", { name: "Saving…" }).hasAttribute("disabled")).toBe(true);
	});
});
