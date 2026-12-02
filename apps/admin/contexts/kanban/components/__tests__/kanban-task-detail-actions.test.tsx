// @vitest-environment jsdom
// An item's page as a command surface: the actions it hands the command palette (move to another parent, change
// the status — warning first when that finishes unfinished work — and edit), deleting it, the trail back up the
// hierarchy, and the loading and failed page. The page's sections are probes: each has its own suite.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { ApiError } from "@workspace/client/lib/api/api-request";
import { SessionAbilityProvider } from "@workspace/client/lib/contexts/authorization";
import { ClientTestProviders } from "@workspace/client/testing/client-test-providers";
import { PERMISSION, type CapabilitySlug, type KanbanAncestor, type KanbanColumn, type KanbanTaskDetail } from "@workspace/shared";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AdminBreadcrumbProvider } from "@/components/common/admin-breadcrumb";
import type { FocusActions } from "@/lib/palette/focus-actions";
import { ROUTES } from "@/lib/routes";
import { FEATURE_ANCESTOR, kanbanTaskDetail, STORY_ID, TODO_COLUMN } from "@/testing/kanban-test-fixtures";

import { column } from "../../lib/__tests__/kanban-fixtures";
import type { KanbanPendingFinish } from "../kanban-finish-warning-dialog";
import type { KanbanMoveTarget } from "../kanban-move-to-dialog";
import { KanbanTaskDetailView } from "../kanban-task-detail-view";

interface MutationOptions {
	readonly onSuccess: () => Promise<void>;
	readonly onError: (error: Error) => void;
}

/** The actions the page last handed the command palette. */
interface PublishedActions {
	actions: FocusActions | null;
}

const { push, moved, deleted, toastSuccess, toastError } = vi.hoisted(() => ({
	push: vi.fn<(href: string) => void>(),
	moved: vi.fn<(input: { readonly taskId: string; readonly columnId: string }) => void>(),
	deleted: vi.fn<(input: { readonly taskId: string }) => void>(),
	toastSuccess: vi.fn<(message: { readonly title: string }) => void>(),
	toastError: vi.fn<(message: { readonly title: string; readonly description?: string }) => void>(),
}));
const published: PublishedActions = { actions: null };

/** What the item and its board answer in the current test. */
let taskAnswer: { readonly data: { readonly data: KanbanTaskDetail } | undefined; readonly isError: boolean };
/** The item's board's columns, or `undefined` while the board is still loading. */
let boardColumns: readonly KanbanColumn[] | undefined;
/** How the next status change ends: moved, or refused with this error. */
let moveOutcome: "moved" | Error = "moved";

function taskQuery(): typeof taskAnswer & { readonly refetch: () => Promise<void> } {
	return { ...taskAnswer, refetch: (): Promise<void> => Promise.resolve() };
}

function boardQuery(): { readonly data: { readonly data: { readonly columns: readonly KanbanColumn[] } } | undefined } {
	return { data: boardColumns === undefined ? undefined : { data: { columns: boardColumns } } };
}

function moveMutation(options: MutationOptions): { readonly mutate: (input: { readonly taskId: string; readonly columnId: string }) => void } {
	return {
		mutate: (input): void => {
			moved(input);
			if (moveOutcome === "moved") {
				void options.onSuccess();
			} else {
				options.onError(moveOutcome);
			}
		},
	};
}

/** How the next delete ends: deleted, or refused with this error. */
let deleteOutcome: "deleted" | Error = "deleted";

function deleteMutation(options: MutationOptions): { readonly mutateAsync: (input: { readonly taskId: string }) => Promise<void> } {
	return {
		mutateAsync: async (input): Promise<void> => {
			deleted(input);
			if (deleteOutcome === "deleted") {
				await options.onSuccess();
				return;
			}
			options.onError(deleteOutcome);
			throw deleteOutcome;
		},
	};
}

vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({
		api: { kanban: { task: { useQuery: taskQuery }, board: { useQuery: boardQuery }, moveTask: { useMutation: moveMutation }, deleteTask: { useMutation: deleteMutation } } },
	}),
}));
vi.mock("@workspace/client/lib/navigation/use-progress-router", () => ({ useProgressRouter: (): object => ({ push }) }));
vi.mock("@workspace/ui/components/toast", async (importOriginal) => ({
	...(await importOriginal<typeof import("@workspace/ui/components/toast")>()),
	toastMessage: { success: toastSuccess, error: toastError, info: vi.fn(), warning: vi.fn() },
}));
vi.mock("@/lib/palette/focus-actions", async (importOriginal) => ({
	...(await importOriginal<typeof import("@/lib/palette/focus-actions")>()),
	usePublishFocusActions: (actions: FocusActions | null): void => {
		published.actions = actions;
	},
}));

function Nothing(): null {
	return null;
}

function MoveToProbe({ target, onClose }: { readonly target: KanbanMoveTarget | null; readonly onClose: () => void }): React.JSX.Element | null {
	if (target === null) {
		return null;
	}
	return (
		<div>
			<output aria-label="Move to">{`${target.title} under ${target.parent?.title ?? "nothing"}`}</output>
			<button type="button" onClick={onClose}>
				Close Move to
			</button>
		</div>
	);
}

interface FinishWarningProbeProps<TPending extends KanbanPendingFinish> {
	readonly pending: TPending | null;
	readonly onConfirm: (pending: TPending) => void;
	readonly onCancel: () => void;
}

function FinishWarningProbe<TPending extends KanbanPendingFinish>({ pending, onConfirm, onCancel }: FinishWarningProbeProps<TPending>): React.JSX.Element | null {
	return pending === null ? null : <OpenFinishWarningProbe pending={pending} onConfirm={onConfirm} onCancel={onCancel} />;
}

function OpenFinishWarningProbe<TPending extends KanbanPendingFinish>({
	pending,
	onConfirm,
	onCancel,
}: FinishWarningProbeProps<TPending> & { readonly pending: TPending }): React.JSX.Element {
	const confirm = React.useCallback((): void => {
		onConfirm(pending);
	}, [onConfirm, pending]);
	return (
		<div role="alertdialog" aria-label="Finish anyway?">
			<button type="button" onClick={confirm}>
				Finish anyway
			</button>
			<button type="button" onClick={onCancel}>
				Keep it open
			</button>
		</div>
	);
}

vi.mock("../kanban-task-sections", () => ({ KanbanActivitySection: Nothing, KanbanChecklistSection: Nothing, KanbanChildrenSection: Nothing, KanbanLinksSection: Nothing }));
vi.mock("../kanban-task-attachments", () => ({ KanbanTaskAttachments: Nothing }));
vi.mock("../kanban-task-comments", () => ({ KanbanTaskComments: Nothing }));
vi.mock("../kanban-task-overview", () => ({ KanbanTaskProperties: Nothing, KanbanWatchButton: Nothing }));
vi.mock("../kanban-move-to-dialog", () => ({ KanbanMoveToDialog: MoveToProbe }));
vi.mock("../kanban-finish-warning-dialog", async (importOriginal) => ({
	...(await importOriginal<typeof import("../kanban-finish-warning-dialog")>()),
	KanbanFinishWarningDialog: FinishWarningProbe,
}));

const EDITOR: readonly CapabilitySlug[] = [PERMISSION.KANBAN_TASK.READ, PERMISSION.KANBAN_TASK.UPDATE, PERMISSION.KANBAN_TASK.DELETE, PERMISSION.KANBAN_TASK.CREATE];
const REVIEW_ID = "0199d0c0-0000-7000-8000-0000000000a5";
const DONE_ID = "0199d0c0-0000-7000-8000-0000000000a6";
const EXECUTION: readonly KanbanColumn[] = [column(TODO_COLUMN.id, "To Do", []), column(REVIEW_ID, "Review", [], "REVIEW"), column(DONE_ID, "Done", [], "DONE")];
const PLANNING_READY_ID = "0199d0c0-0000-7000-8000-0000000000a7";
const PLANNING: readonly KanbanColumn[] = [
	{ id: PLANNING_READY_ID, board: "PLANNING", title: "Ready", stage: "READY", version: 0, tasks: [] },
	{ id: "0199d0c0-0000-7000-8000-0000000000a8", board: "PLANNING", title: "Delivered", stage: "DELIVERED", version: 0, tasks: [] },
];

function renderPage(capabilities: readonly CapabilitySlug[] = EDITOR): void {
	render(
		<QueryClientProvider client={new QueryClient()}>
			<ClientTestProviders>
				<AdminBreadcrumbProvider pathname={ROUTES.kanban.task(STORY_ID)}>
					<SessionAbilityProvider capabilities={capabilities} namespace="platform">
						<KanbanTaskDetailView taskId={STORY_ID} />
					</SessionAbilityProvider>
				</AdminBreadcrumbProvider>
			</ClientTestProviders>
		</QueryClientProvider>,
	);
}

/** Runs the palette action labelled `label`. */
function runAction(label: string): void {
	const action = published.actions?.actions.find((candidate): boolean => candidate.label === label);
	if (action === undefined) {
		throw new Error(`The page offers no "${label}" action`);
	}
	act((): void => {
		action.run();
	});
}

beforeEach((): void => {
	taskAnswer = { data: { data: kanbanTaskDetail() }, isError: false };
	boardColumns = EXECUTION;
	moveOutcome = "moved";
	deleteOutcome = "deleted";
	published.actions = null;
});

afterEach((): void => {
	cleanup();
	vi.clearAllMocks();
});

describe("KanbanTaskDetailView", () => {
	it("sketches the page while the item loads, and says when it could not load", () => {
		taskAnswer = { data: undefined, isError: false };
		renderPage();
		expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
		cleanup();

		taskAnswer = { data: undefined, isError: true };
		renderPage();
		expect(screen.getByRole("alert").textContent).toBe("Could not load this item.");
		expect(screen.getByRole("link", { name: "Back to the board" })).toBeTruthy();
	});

	it("names the page by the item's key, with a trail back up the hierarchy", () => {
		renderPage();

		expect(screen.getByRole("heading", { level: 1, name: "Ship the board" })).toBeTruthy();
		const trail = screen.getByRole("navigation", { name: "Hierarchy" });
		expect(
			within(trail)
				.getByRole("link", { name: /Staff boards/u })
				.getAttribute("href"),
		).toBe(ROUTES.kanban.task(FEATURE_ANCESTOR.id));
		expect(published.actions?.heading).toBe("STORY-12");
	});

	it("offers the palette a status change to every other column, each moving the item to its top", async () => {
		renderPage();

		expect(published.actions?.actions.map((action) => action.label)).toEqual(["Move to…", "Change status to Review", "Change status to Done", "Edit"]);
		runAction("Change status to Review");

		expect(moved).toHaveBeenCalledWith({ taskId: STORY_ID, columnId: REVIEW_ID, afterTaskId: null, version: 2 });
		// The toast follows the boards' and the item's refresh.
		await vi.waitFor((): void => {
			expect(toastSuccess).toHaveBeenCalledWith({ title: "Status changed" });
		});
	});

	it("offers no status change until the item's board has loaded", () => {
		boardColumns = undefined;
		renderPage();

		expect(published.actions?.actions.map((action) => action.label)).toEqual(["Move to…", "Edit"]);
	});

	it("warns before finishing an item with open criteria, and moves it only once confirmed", () => {
		renderPage();

		runAction("Change status to Done");
		expect(moved).not.toHaveBeenCalled();
		fireEvent.click(screen.getByRole("button", { name: "Keep it open" }));
		expect(screen.queryByRole("alertdialog")).toBeNull();
		expect(moved).not.toHaveBeenCalled();

		runAction("Change status to Done");
		fireEvent.click(screen.getByRole("button", { name: "Finish anyway" }));
		expect(moved).toHaveBeenCalledWith(expect.objectContaining({ columnId: DONE_ID }));
	});

	it("says why a status change was refused", () => {
		moveOutcome = new ApiError({ message: "stale", error: "KANBAN_TASK_STALE", statusCode: 409 });
		renderPage();

		runAction("Change status to Review");

		expect(toastError).toHaveBeenCalledWith(
			expect.objectContaining({ title: "Could not change the status", description: "Someone else moved or edited this item first. Reload it and try again." }),
		);
	});

	it("opens Move to… with the item's current parent, and Edit on its editor", () => {
		renderPage();

		fireEvent.click(screen.getByRole("button", { name: /Move to…/u }));
		expect(screen.getByRole("status", { name: "Move to" }).textContent).toBe("Ship the board under Staff boards");
		fireEvent.click(screen.getByRole("button", { name: "Close Move to" }));
		expect(screen.queryByRole("status", { name: "Move to" })).toBeNull();

		runAction("Edit");
		expect(push).toHaveBeenCalledWith(ROUTES.kanban.editTask(STORY_ID));
	});

	it("moves a top-level item under nothing, and offers no Move to… for an epic", () => {
		taskAnswer = { data: { data: kanbanTaskDetail({ ancestors: [], parentId: null }) }, isError: false };
		renderPage();
		runAction("Move to…");
		expect(screen.getByRole("status", { name: "Move to" }).textContent).toBe("Ship the board under nothing");
		cleanup();

		taskAnswer = { data: { data: kanbanTaskDetail({ type: "EPIC", key: null, ancestors: [], parentId: null }) }, isError: false };
		renderPage();
		expect(screen.queryByRole("button", { name: /Move to…/u })).toBeNull();
		expect(published.actions?.heading).toBe("Ship the board");
	});

	it("shows a blocked planning feature without a description, and warns before delivering it", () => {
		const keylessEpic: KanbanAncestor = { ...FEATURE_ANCESTOR, id: "0199d0c0-0000-7000-8000-0000000000b9", key: null, type: "EPIC", title: "Loyalty" };
		taskAnswer = {
			data: {
				data: kanbanTaskDetail({
					type: "FEATURE",
					key: "FEATURE-3",
					description: "",
					isBlocked: true,
					ancestors: [keylessEpic],
					parentId: keylessEpic.id,
					column: { id: PLANNING_READY_ID, board: "PLANNING", title: "Ready", stage: "READY" },
					columnId: PLANNING_READY_ID,
				}),
			},
			isError: false,
		};
		boardColumns = PLANNING;
		renderPage();

		expect(screen.getByText("No description yet.")).toBeTruthy();
		expect(within(screen.getByRole("navigation", { name: "Hierarchy" })).getByRole("link", { name: /Loyalty/u })).toBeTruthy();
		runAction("Change status to Delivered");
		expect(screen.getByRole("alertdialog", { name: "Finish anyway?" })).toBeTruthy();
	});

	it("says why a delete was refused", async () => {
		deleteOutcome = new ApiError({ message: "children", error: "KANBAN_ITEM_HAS_CHILDREN", statusCode: 409 });
		renderPage();

		fireEvent.click(screen.getByRole("button", { name: "Delete" }));
		const dialog = await screen.findByRole("alertdialog");
		await act(async (): Promise<void> => {
			fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
			await Promise.resolve();
		});

		expect(toastError).toHaveBeenCalledWith(expect.objectContaining({ title: "Could not delete the item", description: "Delete or move its children first." }));
	});

	it("offers a reader nothing to change: no palette actions, no edit, move or delete", () => {
		renderPage([PERMISSION.KANBAN_TASK.READ]);

		expect(published.actions).toBeNull();
		expect(screen.queryByRole("link", { name: /^Edit/u })).toBeNull();
		expect(screen.queryByRole("button", { name: "Delete" })).toBeNull();
	});

	it("deletes the item once confirmed, then returns to its board", async () => {
		renderPage();

		fireEvent.click(screen.getByRole("button", { name: "Delete" }));
		const dialog = await screen.findByRole("alertdialog");
		await act(async (): Promise<void> => {
			fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
			await Promise.resolve();
		});

		expect(deleted).toHaveBeenCalledWith({ taskId: STORY_ID });
		expect(toastSuccess).toHaveBeenCalledWith({ title: "Item deleted" });
		expect(push).toHaveBeenCalled();
	});
});
