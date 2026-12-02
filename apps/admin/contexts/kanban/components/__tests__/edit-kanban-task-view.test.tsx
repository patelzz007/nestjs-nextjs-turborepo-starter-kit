// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ApiError } from "@workspace/client/lib/api/api-request";
import { ClientTestProviders } from "@workspace/client/testing/client-test-providers";
import type { KanbanTaskDetail } from "@workspace/shared";
import { toastMessage } from "@workspace/ui/components/toast";
import { chooseOption } from "@workspace/ui/testing/select";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { EditKanbanTaskView } from "@/contexts/kanban/components/edit-kanban-task-view";
import { ROUTES } from "@/lib/routes";
import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";
import { CAROL, DAN, FEATURE_ANCESTOR, kanbanTaskDetail, STORY_ID } from "@/testing/kanban-test-fixtures";

interface MutationOptions {
	readonly onSuccess: (response: { readonly data: KanbanTaskDetail }) => Promise<void>;
	readonly onError: (error: Error) => void;
}

interface EditState {
	task: KanbanTaskDetail | undefined;
	isError: boolean;
	isSaving: boolean;
	failure: Error | null;
	readonly saved: object[];
}

const state = vi.hoisted((): EditState => ({ task: undefined, isError: false, isSaving: false, failure: null, saved: [] }));
const { push } = vi.hoisted(() => ({ push: vi.fn<(href: string) => void>() }));

vi.mock("@workspace/client/lib/navigation/use-progress-router", () => ({ useProgressRouter: (): object => ({ push }) }));
vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({
		api: {
			kanban: {
				task: { useQuery: (): object => ({ data: state.task === undefined ? undefined : { data: state.task }, isError: state.isError }) },
				people: { useQuery: (): object => ({ data: { data: { people: [CAROL, DAN] } } }) },
				updateTask: {
					useMutation: (options: MutationOptions): object => ({
						isPending: state.isSaving,
						mutate: (input: object): void => {
							state.saved.push(input);
							if (state.failure === null) {
								void options.onSuccess({ data: state.task ?? kanbanTaskDetail() });
								return;
							}
							options.onError(state.failure);
						},
					}),
				},
			},
		},
	}),
}));

function renderEdit(): void {
	render(
		<QueryClientProvider client={new QueryClient()}>
			<EditKanbanTaskView taskId={STORY_ID} />
		</QueryClientProvider>,
		{ wrapper: ClientTestProviders },
	);
}

async function save(): Promise<void> {
	await act(async (): Promise<void> => {
		fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
		await Promise.resolve();
	});
}

beforeEach((): void => {
	state.task = kanbanTaskDetail();
	state.isError = false;
	state.isSaving = false;
	state.failure = null;
	state.saved.length = 0;
});

afterEach((): void => {
	cleanup();
	vi.restoreAllMocks();
	vi.clearAllMocks();
});

describe("EditKanbanTaskView", () => {
	installJsdomUiShims();

	it("holds a placeholder while the item loads, and says when it can't", () => {
		state.task = undefined;
		renderEdit();
		expect(screen.queryByRole("button", { name: "Save changes" })).toBeNull();
		cleanup();

		state.isError = true;
		renderEdit();
		expect(screen.getByRole("alert").textContent).toBe("Could not load this item.");
	});

	it("edits a story's details, criteria, planning and estimate, then opens it", async () => {
		renderEdit();

		expect(screen.getByText(FEATURE_ANCESTOR.title)).toBeTruthy();
		expect(screen.getByText("Back to the story").closest("a")?.getAttribute("href")).toBe(ROUTES.kanban.task(STORY_ID));
		fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Ship the new board" } });
		fireEvent.change(screen.getByLabelText("Labels (comma-separated)"), { target: { value: "kanban, q4" } });
		fireEvent.click(screen.getByRole("button", { name: "Add criterion" }));
		await chooseOption("Priority", "Low");
		await chooseOption("Assignee", "Dan Brown");
		fireEvent.change(screen.getByLabelText("Progress (%)"), { target: { value: "60" } });
		await save();

		await waitFor((): void => {
			expect(push).toHaveBeenCalledWith(ROUTES.kanban.task(STORY_ID));
		});
		expect(state.saved).toMatchObject([
			{ taskId: STORY_ID, title: "Ship the new board", labels: ["kanban", "q4"], priority: "LOW", assigneeId: DAN.id, progress: 60, version: 2 },
		]);
	});

	it("edits a subtask's steps, shows the story's dates instead of its own, and has no estimate", () => {
		state.task = kanbanTaskDetail({ type: "SUBTASK", key: "SUBTASK-9", storyPoints: null, startAt: null, dueAt: null, ancestors: [] });
		renderEdit();

		expect(screen.getByText("Steps")).toBeTruthy();
		expect(screen.queryByText("Acceptance criteria")).toBeNull();
		expect(screen.getByText(/Follows its story's dates/u)).toBeTruthy();
		expect(screen.queryByLabelText("Story points")).toBeNull();
		expect(screen.getByText("None")).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "Add step" }));
		expect(screen.getByLabelText("Sub-subtask 1 title")).toBeTruthy();
	});

	it("shows an epic's estimate from its stories, and no parent", () => {
		state.task = kanbanTaskDetail({ type: "EPIC", key: "EPIC-1", parentId: null, ancestors: [], storyPoints: null });
		renderEdit();

		expect(screen.getByText("Estimated by its stories: 8 points, 5 done.")).toBeTruthy();
		expect(screen.queryByText("Parent")).toBeNull();
		expect(screen.getByLabelText("Start date")).toBeTruthy();
	});

	it("says why a save was refused, in the board's own words", async () => {
		const refused = vi.spyOn(toastMessage, "error");
		state.failure = new ApiError({ message: "stale", error: "KANBAN_TASK_STALE", statusCode: 409 });
		renderEdit();

		await save();

		await waitFor((): void => {
			expect(refused).toHaveBeenCalledWith({
				title: "Could not save the story",
				description: "Someone else changed this item while you were editing. Reload the page to edit the latest version.",
			});
		});
		expect(push).not.toHaveBeenCalled();
	});

	it("shows the save in flight", () => {
		state.isSaving = true;
		renderEdit();

		expect(screen.getByRole("button", { name: "Saving…" }).hasAttribute("disabled")).toBe(true);
	});

	it("keeps a story without a title from saving", async () => {
		renderEdit();

		fireEvent.change(screen.getByLabelText("Title"), { target: { value: "" } });
		await save();

		expect(state.saved).toEqual([]);
	});
});
