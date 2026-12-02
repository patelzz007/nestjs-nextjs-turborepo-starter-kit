// @vitest-environment jsdom
// An item page's sections on their own: the checklist (a subtask's steps or a feature's or story's acceptance
// criteria, ticked in place), the items one level down (with "Add …" under this item), the linked items (grouped by
// kind, linked and unlinked in place) and the folded history (paged, empty or failed). Each change is a mutation;
// a refused one says why.
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { ApiError } from "@workspace/client/lib/api/api-request";
import { ClientTestProviders } from "@workspace/client/testing/client-test-providers";
import {
	ApiPaginatedMetaSchema,
	KanbanActivitySchema,
	type ApiPaginatedMeta,
	type KanbanActivity,
	type KanbanColumn,
	type KanbanItemSummary,
	type KanbanTaskDetail,
} from "@workspace/shared";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CAROL, DAN, KANBAN_FIXTURE_NOW, kanbanTaskDetail, STORY_ID, TODO_COLUMN } from "@/testing/kanban-test-fixtures";

import { column } from "../../lib/__tests__/kanban-fixtures";
import type { KanbanTaskFormValues } from "../../lib/kanban-task-form";
import { KanbanActivitySection, KanbanChecklistSection, KanbanChildrenSection, KanbanLinksSection } from "../kanban-task-sections";

interface MutationOptions {
	readonly onSuccess: (response: object) => Promise<void> | void;
	readonly onError: (error: Error) => void;
}

const { sent, toastError, onUpdated, activityQuery } = vi.hoisted(() => ({
	sent: vi.fn<(mutation: string, input: object) => void>(),
	toastError: vi.fn<(message: { readonly title: string; readonly description?: string }) => void>(),
	onUpdated: vi.fn<(response: object) => Promise<void>>(),
	activityQuery: vi.fn<(input: { readonly taskId: string; readonly page: number }) => void>(),
}));

/** How the next mutation ends: done, or refused with this error. */
let outcome: "done" | Error = "done";
let boardColumns: readonly KanbanColumn[] | undefined;
let activityAnswer: {
	readonly data: { readonly data: readonly KanbanActivity[]; readonly meta: ApiPaginatedMeta } | undefined;
	readonly isError: boolean;
	readonly isLoading: boolean;
};

function mutationFor(name: string): { readonly useMutation: (options: MutationOptions) => object } {
	return {
		useMutation: (options: MutationOptions): object => ({
			isPending: false,
			mutate: (input: object): void => {
				sent(name, input);
				if (outcome === "done") {
					void options.onSuccess({ data: {} });
				} else {
					options.onError(outcome);
				}
			},
		}),
	};
}

function boardAnswer(): { readonly data: { readonly data: { readonly columns: readonly KanbanColumn[] } } | undefined } {
	return { data: boardColumns === undefined ? undefined : { data: { columns: boardColumns } } };
}

function activityAnswerFor(input: { readonly taskId: string; readonly page: number }): typeof activityAnswer & { readonly isFetching: boolean } {
	activityQuery(input);
	return { ...activityAnswer, isFetching: false };
}

vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({
		api: {
			kanban: {
				board: { useQuery: boardAnswer },
				activity: { useQuery: activityAnswerFor },
				setChecklistItem: mutationFor("setChecklistItem"),
				addLink: mutationFor("addLink"),
				removeLink: mutationFor("removeLink"),
			},
		},
	}),
}));
vi.mock("@workspace/ui/components/toast", async (importOriginal) => ({
	...(await importOriginal<typeof import("@workspace/ui/components/toast")>()),
	toastMessage: { success: vi.fn(), error: toastError, info: vi.fn(), warning: vi.fn() },
}));
vi.mock("../../lib/use-kanban-item-update", () => ({ useKanbanItemUpdate: (): typeof onUpdated => onUpdated }));

function CreateDialogProbe({ draft, onClose }: { readonly draft: KanbanTaskFormValues | null; readonly onClose: () => void }): React.JSX.Element | null {
	return draft === null ? null : (
		<>
			<output aria-label="New item">{`${draft.type} under ${draft.parentId}`}</output>
			<button type="button" onClick={onClose}>
				Close the new item
			</button>
		</>
	);
}

/** The item picker, replaced by a button that picks one known item. */
function ItemPickerProbe({ value, onChange }: { readonly value: string; readonly onChange: (id: string) => void }): React.JSX.Element {
	const pickDan = React.useCallback((): void => {
		onChange(DAN_ITEM_ID);
	}, [onChange]);
	return (
		<button type="button" aria-label={`Pick an item (picked: ${value === "" ? "none" : value})`} onClick={pickDan}>
			pick
		</button>
	);
}

vi.mock("../create-kanban-task-dialog", () => ({ CreateKanbanTaskDialog: CreateDialogProbe }));
vi.mock("../kanban-pickers", () => ({ KanbanItemPicker: ItemPickerProbe }));

const DAN_ITEM_ID = "0199d0c0-0000-7000-8000-0000000004a9";

function summary(fields: Partial<KanbanItemSummary> & Pick<KanbanItemSummary, "id" | "title">): KanbanItemSummary {
	return { key: null, type: "TASK", priority: "MEDIUM", storyPoints: null, assignee: null, column: TODO_COLUMN, ...fields };
}

function meta(page: number, totalPages: number): ApiPaginatedMeta {
	return ApiPaginatedMetaSchema.parse({
		correlationId: "fixture",
		timestamp: KANBAN_FIXTURE_NOW,
		limit: 15,
		total: totalPages * 15,
		page,
		totalPages,
		nextCursor: null,
		hasNext: page < totalPages,
		hasPrevious: page > 1,
	});
}

const SUBTASK: KanbanTaskDetail = kanbanTaskDetail({
	type: "SUBTASK",
	steps: { done: 1, total: 3 },
	stepItems: [
		{ id: "0199d0c0-0000-7000-8000-0000000004a1", title: "Measure", isDone: true, depth: 0, assignee: CAROL },
		{ id: "0199d0c0-0000-7000-8000-0000000004a2", title: "Sketch", isDone: false, depth: 1, assignee: null },
		{ id: "0199d0c0-0000-7000-8000-0000000004a3", title: "Detail", isDone: false, depth: 0, assignee: null },
	],
});

function renderNode(node: React.ReactNode): void {
	render(node, { wrapper: ClientTestProviders });
}

beforeEach((): void => {
	outcome = "done";
	boardColumns = [column(TODO_COLUMN.id, "To Do", [])];
	activityAnswer = { data: { data: [], meta: meta(1, 1) }, isError: false, isLoading: false };
	onUpdated.mockResolvedValue(undefined);
});

afterEach((): void => {
	cleanup();
	vi.clearAllMocks();
});

describe("KanbanChecklistSection", () => {
	it("lists a subtask's steps at their depth, ticks one in place, and links to the editor", () => {
		renderNode(<KanbanChecklistSection task={SUBTASK} canEdit editHref="/edit" />);

		expect(screen.getByText("1 of 3 done")).toBeTruthy();
		expect(screen.getByRole("link", { name: "Edit list" })).toBeTruthy();
		fireEvent.click(screen.getByRole("checkbox", { name: "Sketch done" }));

		expect(sent).toHaveBeenCalledWith("setChecklistItem", { taskId: STORY_ID, itemId: "0199d0c0-0000-7000-8000-0000000004a2", isDone: true });
		expect(onUpdated).toHaveBeenCalled();
	});

	it("says why a tick was refused", () => {
		outcome = new ApiError({ message: "gone", error: "KANBAN_CHECKLIST_ITEM_NOT_FOUND", statusCode: 404 });
		renderNode(<KanbanChecklistSection task={kanbanTaskDetail()} canEdit editHref="/edit" />);

		fireEvent.click(screen.getByRole("checkbox", { name: "Order survives a reload done" }));

		expect(toastError).toHaveBeenCalledWith(
			expect.objectContaining({ title: "Could not update the checklist", description: "That row was removed meanwhile. The page now shows the latest list." }),
		);
	});

	it("shows a reader the list without the editor link or live boxes, and says when a list is empty", () => {
		renderNode(<KanbanChecklistSection task={kanbanTaskDetail({ acceptanceCriterionItems: [] })} canEdit={false} editHref="/edit" />);
		expect(screen.getByText("No acceptance criteria yet. Add them on the edit page.")).toBeTruthy();
		expect(screen.queryByRole("link", { name: "Edit list" })).toBeNull();
		cleanup();

		renderNode(<KanbanChecklistSection task={kanbanTaskDetail({ type: "SUBTASK", stepItems: [] })} canEdit editHref="/edit" />);
		expect(screen.getByText("No steps yet. Break the subtask down on its edit page.")).toBeTruthy();
	});

	it("has no checklist for an epic or a task", () => {
		const { container } = render(<KanbanChecklistSection task={kanbanTaskDetail({ type: "EPIC" })} canEdit editHref="/edit" />, { wrapper: ClientTestProviders });

		expect(container.textContent).toBe("");
	});
});

describe("KanbanChildrenSection", () => {
	it("lists the items one level down and adds one under this item in the first column", () => {
		const story = kanbanTaskDetail({
			rollup: { children: { done: 1, total: 2 }, points: { done: 0, total: 0 } },
			children: [summary({ id: "0199d0c0-0000-7000-8000-0000000004b1", title: "Wire the API", key: "TASK-4", storyPoints: 3, assignee: DAN })],
		});
		renderNode(<KanbanChildrenSection task={story} canCreate />);

		expect(screen.getByText("1 of 2 done")).toBeTruthy();
		expect(screen.getByRole("link", { name: "Wire the API" })).toBeTruthy();
		expect(screen.getByRole("link", { name: "Open the execution board" })).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "Add task" }));

		expect(screen.getByRole("status", { name: "New item" }).textContent).toBe(`TASK under ${STORY_ID}`);
		fireEvent.click(screen.getByRole("button", { name: "Close the new item" }));
		expect(screen.queryByRole("status", { name: "New item" })).toBeNull();
	});

	it("points an epic's features at the planning board, and keeps Add closed until the board has loaded", () => {
		boardColumns = undefined;
		renderNode(<KanbanChildrenSection task={kanbanTaskDetail({ type: "EPIC", children: [] })} canCreate />);

		expect(screen.getByText("No features yet.")).toBeTruthy();
		expect(screen.getByRole("link", { name: "Open the planning board" })).toBeTruthy();
		expect(screen.getByRole("button", { name: "Add feature" })).toHaveProperty("disabled", true);
	});

	it("shows a reader only that there is nothing yet, and a subtask no children at all", () => {
		renderNode(<KanbanChildrenSection task={kanbanTaskDetail({ children: [] })} canCreate={false} />);
		expect(screen.getByText("No tasks yet.")).toBeTruthy();
		expect(screen.queryByRole("list")).toBeNull();
		cleanup();

		const { container } = render(<KanbanChildrenSection task={kanbanTaskDetail({ type: "SUBTASK" })} canCreate />, { wrapper: ClientTestProviders });
		expect(container.textContent).toBe("");
	});
});

describe("KanbanLinksSection", () => {
	const LINKED = kanbanTaskDetail({
		links: [
			{ id: "0199d0c0-0000-7000-8000-0000000004c1", kind: "BLOCKS", item: summary({ id: "0199d0c0-0000-7000-8000-0000000004c2", title: "Activity timeline", type: "STORY" }) },
			{ id: "0199d0c0-0000-7000-8000-0000000004c3", kind: "RELATES_TO", item: summary({ id: "0199d0c0-0000-7000-8000-0000000004c4", title: "Docs page" }) },
		],
	});

	it("groups the links by kind, and removes one in place", () => {
		renderNode(<KanbanLinksSection task={LINKED} canEdit />);

		expect(screen.getByRole("heading", { name: "Blocks" })).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: "Remove the link to Docs page" }));

		expect(sent).toHaveBeenCalledWith("removeLink", { taskId: STORY_ID, linkId: "0199d0c0-0000-7000-8000-0000000004c3" });
	});

	it("links the picked item as the chosen kind, then clears the pick", () => {
		renderNode(<KanbanLinksSection task={LINKED} canEdit />);
		expect(screen.getByRole("button", { name: "Link" })).toHaveProperty("disabled", true);

		fireEvent.click(screen.getByRole("button", { name: "Pick an item (picked: none)" }));
		fireEvent.click(screen.getByRole("button", { name: "Link" }));

		expect(sent).toHaveBeenCalledWith("addLink", { taskId: STORY_ID, targetTaskId: DAN_ITEM_ID, kind: "RELATES_TO" });
		expect(screen.getByRole("button", { name: "Pick an item (picked: none)" })).toBeTruthy();
	});

	it("says why a link or an unlink was refused", () => {
		outcome = new ApiError({ message: "exists", error: "KANBAN_LINK_EXISTS", statusCode: 409 });
		renderNode(<KanbanLinksSection task={LINKED} canEdit />);

		fireEvent.click(screen.getByRole("button", { name: "Pick an item (picked: none)" }));
		fireEvent.click(screen.getByRole("button", { name: "Link" }));
		expect(toastError).toHaveBeenLastCalledWith(expect.objectContaining({ title: "Could not link the items", description: "These items are linked already." }));

		outcome = new ApiError({ message: "gone", error: "KANBAN_LINK_NOT_FOUND", statusCode: 404 });
		fireEvent.click(screen.getByRole("button", { name: "Remove the link to Docs page" }));
		expect(toastError).toHaveBeenLastCalledWith(expect.objectContaining({ title: "Could not remove the link", description: "That link was removed meanwhile." }));
	});

	it("shows a reader the links without the picker, and says when there are none", () => {
		renderNode(<KanbanLinksSection task={kanbanTaskDetail({ links: [] })} canEdit={false} />);

		expect(screen.getByText("Not linked to anything yet.")).toBeTruthy();
		expect(screen.queryByRole("button", { name: "Link" })).toBeNull();
	});
});

describe("KanbanActivitySection", () => {
	const ENTRY = KanbanActivitySchema.parse({
		id: "0199d0c0-0000-7000-8000-0000000004d1",
		taskId: STORY_ID,
		kind: "MOVED",
		field: null,
		from: "To Do",
		to: "Review",
		actor: CAROL,
		createdAt: KANBAN_FIXTURE_NOW,
	});

	function openHistory(): void {
		renderNode(<KanbanActivitySection taskId={STORY_ID} />);
		fireEvent.click(screen.getByRole("button", { name: "History" }));
	}

	it("loads the history only once opened, and pages through it", () => {
		activityAnswer = { data: { data: [ENTRY], meta: meta(2, 3) }, isError: false, isLoading: false };
		renderNode(<KanbanActivitySection taskId={STORY_ID} />);
		expect(activityQuery).not.toHaveBeenCalled();

		fireEvent.click(screen.getByRole("button", { name: "History" }));
		expect(within(screen.getByRole("region", { name: "History" })).getByText("moved this from To Do to Review")).toBeTruthy();
		fireEvent.click(screen.getByRole("button", { name: /next/iu }));
		expect(activityQuery).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2 }));
		fireEvent.click(screen.getByRole("button", { name: /previous/iu }));
		expect(activityQuery).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1 }));

		fireEvent.click(screen.getByRole("button", { name: "History" }));
		expect(screen.queryByText("moved this from To Do to Review")).toBeNull();
	});

	it("says when nothing has happened, when the history could not load, and nothing while it loads", () => {
		openHistory();
		expect(screen.getByText("Nothing has happened yet.")).toBeTruthy();
		cleanup();

		activityAnswer = { data: undefined, isError: true, isLoading: false };
		openHistory();
		expect(screen.getByText("Could not load the history.")).toBeTruthy();
		cleanup();

		activityAnswer = { data: undefined, isError: false, isLoading: true };
		openHistory();
		expect(screen.queryByText("Nothing has happened yet.")).toBeNull();
	});
});
