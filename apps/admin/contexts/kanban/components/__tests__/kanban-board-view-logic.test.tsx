// @vitest-environment jsdom
// The board view's own logic — moves, column order, WIP limits, Move to…, filters, lanes and views — driven through
// the props it hands its children. The children (columns, toolbar, rollup strip, list, table, hierarchy, dialogs)
// are stood in for by probes here; each has its own tests.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ApiError } from "@workspace/client/lib/api/api-request";
import { SessionAbilityProvider } from "@workspace/client/lib/contexts/authorization";
import { ClientTestProviders } from "@workspace/client/testing/client-test-providers";
import { flushUrlUpdates } from "@workspace/client/testing/flush-url-updates";
import { epochMs, PERMISSION, type CapabilitySlug, type KanbanBoard, type KanbanItemRef, type KanbanTask } from "@workspace/shared";
import type { KanbanCommitMeta } from "@workspace/ui/components/kanban";
import { toastMessage } from "@workspace/ui/components/toast";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { KanbanBoardColumnsProps } from "@/contexts/kanban/components/kanban-board-columns";
import type { KanbanMoveToDialogProps } from "@/contexts/kanban/components/kanban-move-to-dialog";
import { KanbanBoardView } from "@/contexts/kanban/components/kanban-board-view";
import type { KanbanRollupStripProps } from "@/contexts/kanban/components/kanban-rollup-strip";
import type { KanbanToolbarProps } from "@/contexts/kanban/components/kanban-toolbar";
import { ancestor, column, DOING_ID, FEATURE_ID, task, TODO_ID } from "@/contexts/kanban/lib/__tests__/kanban-fixtures";
import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

/** The props the view last handed each probed child. */
interface Probes {
	columns: KanbanBoardColumnsProps | undefined;
	toolbar: KanbanToolbarProps | undefined;
	rollup: KanbanRollupStripProps | undefined;
	createDraft: object | null;
	importOpen: boolean;
	closeCreate: (() => void) | undefined;
	closeImport: (() => void) | undefined;
	onMoved: ((parent: KanbanItemRef | null) => void) | undefined;
}

interface BoardState {
	board: KanbanBoard | undefined;
	isError: boolean;
	failing: ReadonlySet<string>;
	readonly calls: Map<string, object[]>;
}

const probes = vi.hoisted((): Probes => ({
	columns: undefined,
	toolbar: undefined,
	rollup: undefined,
	createDraft: null,
	importOpen: false,
	closeCreate: undefined,
	closeImport: undefined,
	onMoved: undefined,
}));
const state = vi.hoisted((): BoardState => ({ board: undefined, isError: false, failing: new Set<string>(), calls: new Map<string, object[]>() }));
const { refetch, prefetch } = vi.hoisted(() => ({ refetch: vi.fn<() => Promise<void>>(), prefetch: vi.fn<(input: object) => void>() }));

interface MutationOptions {
	readonly onSuccess?: (response: { readonly data: KanbanBoard }) => void;
	readonly onError?: (error: Error) => void;
	readonly onSettled?: () => void;
}

function mutation(name: string): (options: MutationOptions) => object {
	return (options: MutationOptions): object => ({
		isPending: false,
		mutate: (input: object): void => {
			state.calls.set(name, [...(state.calls.get(name) ?? []), input]);
			if (state.failing.has(name)) {
				options.onError?.(new ApiError({ message: "stale", error: "KANBAN_TASK_STALE", statusCode: 409 }));
			} else if (state.board !== undefined) {
				options.onSuccess?.({ data: state.board });
			}
			options.onSettled?.();
		},
		mutateAsync: (): Promise<void> => Promise.resolve(),
	});
}

vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({
		api: {
			kanban: {
				board: {
					useQuery: (): object => ({ data: state.board === undefined ? undefined : { data: state.board }, isError: state.isError, refetch }),
					usePrefetch: (): typeof prefetch => prefetch,
				},
				moveTask: { useMutation: mutation("moveTask") },
				moveColumn: { useMutation: mutation("moveColumn") },
				updateColumn: { useMutation: mutation("updateColumn") },
				moveToParent: { useMutation: mutation("moveToParent") },
				search: { useQuery: (): object => ({ data: undefined, isFetching: false }) },
				items: { useQuery: (): object => ({ data: undefined, isFetching: false }) },
			},
			auth: {
				preferences: { useQuery: (): object => ({ data: { data: { preferences: [] } } }) },
				setPreference: { useMutation: mutation("setPreference") },
				resetPreference: { useMutation: mutation("resetPreference") },
			},
		},
	}),
}));

vi.mock("@/contexts/kanban/components/kanban-board-columns", async (importOriginal) => {
	const actual = await importOriginal<typeof import("@/contexts/kanban/components/kanban-board-columns")>();
	return {
		...actual,
		KanbanBoardColumns: (props: KanbanBoardColumnsProps): React.JSX.Element => {
			probes.columns = props;
			return <section aria-label="Board columns" />;
		},
	};
});
vi.mock("@/contexts/kanban/components/kanban-toolbar", () => ({
	KanbanToolbar: (props: KanbanToolbarProps): React.JSX.Element => {
		probes.toolbar = props;
		return <div role="toolbar" aria-label="Board toolbar" />;
	},
}));
vi.mock("@/contexts/kanban/components/kanban-rollup-strip", () => ({
	KanbanRollupStrip: (props: KanbanRollupStripProps): React.JSX.Element => {
		probes.rollup = props;
		return <aside aria-label="Rollup" />;
	},
}));
vi.mock("@/contexts/kanban/components/kanban-hierarchy-view", () => ({ KanbanHierarchyView: (): React.JSX.Element => <p>hierarchy view</p> }));
vi.mock("@/contexts/kanban/components/kanban-task-list", () => ({ KanbanTaskList: (): React.JSX.Element => <p>list view</p> }));
vi.mock("@/contexts/kanban/components/kanban-task-table", () => ({ KanbanTaskTable: (): React.JSX.Element => <p>table view</p> }));
vi.mock("@/contexts/kanban/components/create-kanban-task-dialog", () => ({
	CreateKanbanTaskDialog: ({ draft, onClose }: { readonly draft: object | null; readonly onClose: () => void }): null => {
		probes.createDraft = draft;
		probes.closeCreate = onClose;
		return null;
	},
}));
vi.mock("@/contexts/kanban/components/import-kanban-tasks-dialog", () => ({
	ImportKanbanTasksDialog: ({ open, onClose }: { readonly open: boolean; readonly onClose: () => void }): null => {
		probes.importOpen = open;
		probes.closeImport = onClose;
		return null;
	},
}));
// The real Move to… dialog, with what the view does once a move lands kept for the tests to call.
vi.mock("@/contexts/kanban/components/kanban-move-to-dialog", async (importOriginal) => {
	const actual = await importOriginal<typeof import("@/contexts/kanban/components/kanban-move-to-dialog")>();
	return {
		...actual,
		KanbanMoveToDialog: (props: KanbanMoveToDialogProps): React.JSX.Element => {
			probes.onMoved = props.onMoved;
			return <actual.KanbanMoveToDialog {...props} />;
		},
	};
});

const BOARD_PATH = "/components/kanban-board";
const EVERYTHING: readonly CapabilitySlug[] = [PERMISSION.KANBAN_TASK.CREATE, PERMISSION.KANBAN_TASK.UPDATE, PERMISSION.KANBAN_BOARD.UPDATE];

const FEATURE = ancestor({ id: FEATURE_ID, type: "FEATURE", key: "FEATURE-1", title: "Staff boards" });
const STORY = task({ id: "0199d0c0-0000-7000-8000-0000000000c1", key: "STORY-1", title: "Ship the board", version: 4, parentId: FEATURE_ID, ancestors: [FEATURE] });
const OPEN_STORY = task({
	id: "0199d0c0-0000-7000-8000-0000000000c2",
	key: "STORY-2",
	title: "Open work",
	version: 1,
	rollup: { children: { done: 0, total: 2 }, points: { done: 0, total: 0 } },
});
const DONE_ID = "0199d0c0-0000-7000-8000-0000000000a3";

function board(): KanbanBoard {
	return {
		board: "EXECUTION",
		columns: [
			{ ...column(TODO_ID, "To Do", [STORY, OPEN_STORY]), wipLimit: 2, version: 7 },
			column(DOING_ID, "Doing", [], "IN_PROGRESS"),
			column(DONE_ID, "Done", [], "DONE"),
		],
	};
}

/** What the columns component hands back when a drag lands: the dragged id, where it went, and the new arrangement. */
function commitMeta(kind: "column" | "item", activeId: string, overContainer: string): KanbanCommitMeta<KanbanTask> {
	return {
		kind,
		event: {
			activatorEvent: new Event("pointerdown"),
			active: { id: activeId, data: { current: undefined }, rect: { current: { initial: null, translated: null } } },
			collisions: null,
			delta: { x: 0, y: 0 },
			over: null,
		},
		activeContainer: TODO_ID,
		activeIndex: 0,
		overContainer,
		overIndex: 0,
		previousValue: {},
	};
}

function columnsProbe(): KanbanBoardColumnsProps {
	if (probes.columns === undefined) {
		throw new Error("the board columns were not drawn");
	}
	return probes.columns;
}

function toolbarProbe(): KanbanToolbarProps {
	if (probes.toolbar === undefined) {
		throw new Error("the toolbar was not drawn");
	}
	return probes.toolbar;
}

function renderBoard(capabilities: readonly CapabilitySlug[] = EVERYTHING, initialBoard?: KanbanBoard): void {
	render(
		<QueryClientProvider client={new QueryClient()}>
			<SessionAbilityProvider capabilities={capabilities} namespace="platform">
				<KanbanBoardView
					initialBoard={initialBoard === undefined ? undefined : { success: true, data: initialBoard, meta: { correlationId: "fixture", timestamp: epochMs(0) } }}
				/>
			</SessionAbilityProvider>
		</QueryClientProvider>,
		{ wrapper: ClientTestProviders },
	);
}

function closer(close: (() => void) | undefined): () => void {
	if (close === undefined) {
		throw new Error("the dialog was not drawn");
	}
	return close;
}

function onMovedProbe(): (parent: KanbanItemRef | null) => void {
	if (probes.onMoved === undefined) {
		throw new Error("the Move to… dialog was not drawn");
	}
	return probes.onMoved;
}

function calls(name: string): readonly object[] {
	return state.calls.get(name) ?? [];
}

beforeEach((): void => {
	// Plain columns: the execution board groups by feature unless told otherwise.
	window.history.replaceState(null, "", `${BOARD_PATH}?lanes=none`);
	state.board = board();
	state.isError = false;
	state.failing = new Set<string>();
	state.calls.clear();
	probes.columns = undefined;
	probes.toolbar = undefined;
	probes.rollup = undefined;
	probes.createDraft = null;
	probes.importOpen = false;
	refetch.mockResolvedValue(undefined);
});

afterEach((): void => {
	cleanup();
	vi.restoreAllMocks();
	vi.clearAllMocks();
});

describe("KanbanBoardView: loading", () => {
	installJsdomUiShims();

	it("draws a placeholder until the board arrives, and offers a retry when it can't", () => {
		state.board = undefined;
		renderBoard();
		expect(screen.queryByRole("region", { name: "Board columns" })).toBeNull();
		cleanup();

		state.isError = true;
		renderBoard();
		expect(screen.getByRole("alert").textContent).toContain("Could not load the board.");
		fireEvent.click(screen.getByRole("button", { name: "Try again" }));
		expect(refetch).toHaveBeenCalledTimes(1);
	});
});

describe("KanbanBoardView: moving cards and columns", () => {
	installJsdomUiShims();

	it("sends a dropped card to its new column after the card above it", () => {
		renderBoard();

		act((): void => {
			columnsProbe().onCommit({ [TODO_ID]: [OPEN_STORY], [DOING_ID]: [STORY], [DONE_ID]: [] }, commitMeta("item", STORY.id, DOING_ID));
		});

		expect(calls("moveTask")).toEqual([{ taskId: STORY.id, columnId: DOING_ID, afterTaskId: null, version: 4 }]);
	});

	it("drops a card the board no longer holds without sending anything", () => {
		renderBoard();

		act((): void => {
			columnsProbe().onCommit({ [TODO_ID]: [] }, commitMeta("item", "0199d0c0-0000-7000-8000-0000000000ff", "unknown-column"));
		});

		expect(calls("moveTask")).toEqual([]);
	});

	it("asks before finishing an item whose work is still open, and sends it once confirmed", async () => {
		renderBoard();

		act((): void => {
			columnsProbe().onCommit({ [DONE_ID]: [OPEN_STORY] }, commitMeta("item", OPEN_STORY.id, DONE_ID));
		});
		expect(calls("moveTask")).toEqual([]);
		const dialog = await screen.findByRole("alertdialog");
		fireEvent.click(within(dialog).getByRole("button", { name: /^Mark done/u }));

		await waitFor((): void => {
			expect(calls("moveTask")).toEqual([{ taskId: OPEN_STORY.id, columnId: DONE_ID, afterTaskId: null, version: 1 }]);
		});
	});

	it("on the planning board, asks before delivering an item whose work is still open", async () => {
		const readyId = "0199d0c0-0000-7000-8000-0000000000b1";
		const deliveredId = "0199d0c0-0000-7000-8000-0000000000b2";
		const feature = task({
			id: "0199d0c0-0000-7000-8000-0000000000c9",
			key: "FEATURE-9",
			type: "FEATURE",
			columnId: readyId,
			version: 3,
			rollup: { children: { done: 0, total: 1 }, points: { done: 0, total: 0 } },
		});
		window.history.replaceState(null, "", `${BOARD_PATH}?board=planning&lanes=none`);
		state.board = {
			board: "PLANNING",
			columns: [
				{ id: readyId, board: "PLANNING", title: "Ready", stage: "READY", version: 0, tasks: [feature] },
				{ id: deliveredId, board: "PLANNING", title: "Delivered", stage: "DELIVERED", version: 0, tasks: [] },
			],
		};
		renderBoard();

		act((): void => {
			columnsProbe().onCommit({ [readyId]: [], [deliveredId]: [feature] }, commitMeta("item", feature.id, deliveredId));
		});

		expect(within(await screen.findByRole("alertdialog")).getByRole("button", { name: /^Mark delivered/u })).toBeTruthy();
		expect(calls("moveTask")).toEqual([]);
	});

	it("leaves the card where it was when finishing is cancelled", async () => {
		renderBoard();

		act((): void => {
			columnsProbe().onCommit({ [DONE_ID]: [OPEN_STORY] }, commitMeta("item", OPEN_STORY.id, DONE_ID));
		});
		fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Keep it open" }));

		await waitFor((): void => {
			expect(screen.queryByRole("alertdialog")).toBeNull();
		});
		expect(calls("moveTask")).toEqual([]);
	});

	it("moves a card to another column from its menu, and says why a refused move snapped back", () => {
		const failed = vi.spyOn(toastMessage, "error");
		state.failing = new Set(["moveTask"]);
		renderBoard();

		act((): void => {
			columnsProbe().cardActions?.onMoveToColumn?.(STORY, DOING_ID);
		});

		expect(calls("moveTask")).toEqual([{ taskId: STORY.id, columnId: DOING_ID, afterTaskId: null, version: 4 }]);
		expect(failed).toHaveBeenCalledWith(expect.objectContaining({ title: "Could not save the change" }));
	});

	it("reorders columns by drag and by the column menu, never past either end", () => {
		renderBoard();

		act((): void => {
			columnsProbe().onCommit({ [DOING_ID]: [], [TODO_ID]: [STORY, OPEN_STORY], [DONE_ID]: [] }, commitMeta("column", TODO_ID, DOING_ID));
		});
		expect(calls("moveColumn")).toEqual([{ columnId: TODO_ID, afterColumnId: DOING_ID, version: 7 }]);

		act((): void => {
			columnsProbe().onMoveColumn(TODO_ID, "left");
			columnsProbe().onMoveColumn(DONE_ID, "right");
			columnsProbe().onMoveColumn(DOING_ID, "right");
		});
		expect(calls("moveColumn")).toEqual([
			{ columnId: TODO_ID, afterColumnId: DOING_ID, version: 7 },
			{ columnId: DOING_ID, afterColumnId: DONE_ID, version: 0 },
		]);
	});

	it("sets a column's WIP limit from its menu", () => {
		const saved = vi.spyOn(toastMessage, "success");
		renderBoard();

		act((): void => {
			columnsProbe().onSetWipLimit(TODO_ID);
		});
		expect(screen.getByLabelText("Most items in the column")).toHaveProperty("value", "2");
		fireEvent.change(screen.getByLabelText("Most items in the column"), { target: { value: "4" } });
		fireEvent.click(screen.getByRole("button", { name: "Save limit" }));

		expect(calls("updateColumn")).toEqual([{ columnId: TODO_ID, wipLimit: 4, version: 7 }]);
		expect(saved).toHaveBeenCalledWith({ title: "WIP limit saved" });
	});

	it("opens Move to… for a card, naming its current parent", () => {
		renderBoard();

		act((): void => {
			columnsProbe().cardActions?.onMoveTo?.(STORY);
		});

		expect(screen.getByRole("dialog").textContent).toContain("“Ship the board”");
	});

	it("keeps a reader from dragging, moving or managing anything", () => {
		renderBoard([]);

		expect(columnsProbe().canDragTasks).toBe(false);
		expect(columnsProbe().canDragColumns).toBe(false);
		expect(columnsProbe().cardActions?.onMoveTo).toBeUndefined();
		expect(toolbarProbe().canCreateTasks).toBe(false);
	});
});

describe("KanbanBoardView: adding items", () => {
	installJsdomUiShims();

	it("starts a new story in the first column, in a chosen column, or from a template, and opens the CSV import", () => {
		renderBoard();

		act((): void => {
			toolbarProbe().onAddTask();
		});
		expect(probes.createDraft).toMatchObject({ columnId: TODO_ID, type: "STORY" });
		act((): void => {
			columnsProbe().onAddTask(DOING_ID);
		});
		expect(probes.createDraft).toMatchObject({ columnId: DOING_ID });
		const [template] = toolbarProbe().templates;
		act((): void => {
			toolbarProbe().onAddFromTemplate(template?.key ?? "");
			toolbarProbe().onAddFromTemplate("no-such-template");
		});
		expect(probes.createDraft).toMatchObject({ columnId: TODO_ID });

		act((): void => {
			toolbarProbe().onImportCsv();
		});
		expect(probes.importOpen).toBe(true);
	});
});

describe("KanbanBoardView: views and filters", () => {
	installJsdomUiShims();

	it("switches between the board, list, table and hierarchy views through the URL", async () => {
		renderBoard();

		act((): void => {
			toolbarProbe().onViewChange("list");
		});
		await flushUrlUpdates();
		expect(screen.getByText("list view")).toBeTruthy();

		act((): void => {
			toolbarProbe().onViewChange("table");
		});
		await flushUrlUpdates();
		expect(screen.getByText("table view")).toBeTruthy();

		probes.rollup = undefined;
		act((): void => {
			toolbarProbe().onTypeChange("EPIC");
			toolbarProbe().onViewChange("hierarchy");
		});
		await flushUrlUpdates();
		expect(screen.getByText("hierarchy view")).toBeTruthy();
		// The tree spans both boards: no rollup strip over it.
		expect(screen.queryByRole("complementary", { name: "Rollup" })).toBeNull();
	});

	it("keeps filters in the URL, and drops a type the other board never shows", async () => {
		renderBoard();

		act((): void => {
			toolbarProbe().onPriorityChange("HIGH");
			toolbarProbe().onTeamChange("QA");
			toolbarProbe().onSortChange("priority");
			toolbarProbe().onTypeChange("SUBTASK");
		});
		await flushUrlUpdates();
		const params = new URLSearchParams(window.location.search);
		expect([params.get("priority"), params.get("team"), params.get("sort"), params.get("type")]).toEqual(["HIGH", "QA", "priority", "SUBTASK"]);
		// A sorted board is read-only.
		expect(columnsProbe().canDragTasks).toBe(false);

		act((): void => {
			toolbarProbe().onBoardWarm?.("execution");
			toolbarProbe().onBoardWarm?.("planning");
			toolbarProbe().onBoardChange("planning");
		});
		await flushUrlUpdates();
		expect(prefetch).toHaveBeenCalledWith({ board: "PLANNING" });
		expect(new URLSearchParams(window.location.search).get("type")).toBeNull();
	});

	it("groups cards into lanes by feature, folding lanes one by one or all at once, and resets the grouping", async () => {
		renderBoard();

		act((): void => {
			toolbarProbe().onLanesChange("feature");
		});
		await flushUrlUpdates();
		const collapse = await screen.findByRole("button", { name: "Collapse all" });
		fireEvent.click(collapse);
		fireEvent.click(screen.getByRole("button", { name: "Expand all" }));
		expect(calls("setPreference").length).toBeGreaterThan(0);

		act((): void => {
			toolbarProbe().onShowSubtasksChange?.(false);
			toolbarProbe().onResetGrouping();
		});
		await flushUrlUpdates();
		expect(new URLSearchParams(window.location.search).get("lanes")).toBeNull();
		expect(calls("resetPreference").length).toBeGreaterThan(0);
	});

	it("narrows the board to a feature from the rollup strip, and folds the strip", async () => {
		renderBoard();

		act((): void => {
			probes.rollup?.onSelectFeature(FEATURE_ID);
			probes.rollup?.onToggle();
		});
		await flushUrlUpdates();

		const params = new URLSearchParams(window.location.search);
		expect(params.get("feature")).toBe(FEATURE_ID);
		expect(params.get("rollup")).toBe("closed");

		act((): void => {
			probes.rollup?.onToggle();
		});
		await flushUrlUpdates();
		// Open is the default, so the URL drops it.
		expect(probes.rollup?.isOpen).toBe(true);
	});

	it("commits a typed search to the URL after a pause, and drops a cleared one", async () => {
		renderBoard();

		act((): void => {
			toolbarProbe().onSearchChange("ship");
		});
		await waitFor((): void => {
			expect(new URLSearchParams(window.location.search).get("search")).toBe("ship");
		});

		act((): void => {
			toolbarProbe().onSearchChange("");
		});
		await waitFor((): void => {
			expect(new URLSearchParams(window.location.search).get("search")).toBeNull();
		});
	});

	it("drops a type the board never shows when leaving the hierarchy for a board view", async () => {
		window.history.replaceState(null, "", `${BOARD_PATH}?lanes=none&type=EPIC&view=hierarchy`);
		renderBoard();

		act((): void => {
			toolbarProbe().onViewChange("list");
		});
		await flushUrlUpdates();

		const params = new URLSearchParams(window.location.search);
		expect([params.get("view"), params.get("type")]).toEqual(["list", null]);
	});

	it("starts from the board the server prefetched", () => {
		renderBoard(EVERYTHING, board());

		expect(columnsProbe().columns.map((column) => column.title)).toEqual(["To Do", "Doing", "Done"]);
	});
});

describe("KanbanBoardView: swimlanes", () => {
	installJsdomUiShims();

	it("moves a card within its lane, merged back into the whole board, and folds one lane at a time", async () => {
		window.history.replaceState(null, "", `${BOARD_PATH}?lanes=feature`);
		renderBoard();
		await screen.findByRole("button", { name: "Collapse all" });

		// The probe holds the last lane drawn: the cards with no feature.
		act((): void => {
			columnsProbe().onMoveColumn(TODO_ID, "left");
			columnsProbe().onSetWipLimit(TODO_ID);
			columnsProbe().onValueChange({ [TODO_ID]: [], [DOING_ID]: [OPEN_STORY], [DONE_ID]: [] });
		});
		act((): void => {
			columnsProbe().onCommit({ [TODO_ID]: [], [DOING_ID]: [OPEN_STORY], [DONE_ID]: [] }, commitMeta("item", OPEN_STORY.id, DOING_ID));
		});
		expect(calls("moveTask")).toEqual([{ taskId: OPEN_STORY.id, columnId: DOING_ID, afterTaskId: null, version: 1 }]);
		expect(calls("moveColumn")).toEqual([]);

		const lane = screen.getByRole("button", { name: "Collapse No feature" });
		fireEvent.click(lane);
		expect(screen.getByRole("button", { name: "Expand No feature" }).getAttribute("aria-expanded")).toBe("false");
		fireEvent.click(screen.getByRole("button", { name: "Expand No feature" }));
		expect(screen.getByRole("button", { name: "Collapse No feature" })).toBeTruthy();
	});

	it("says so when no card matches inside the lanes", async () => {
		window.history.replaceState(null, "", `${BOARD_PATH}?lanes=feature&search=nothing-matches-this`);
		renderBoard();

		expect(await screen.findByText("No items match.")).toBeTruthy();
	});
});

describe("KanbanBoardView: closing what it opened", () => {
	installJsdomUiShims();

	it("closes the new item and import dialogs, and the WIP limit and Move to… dialogs on Cancel", async () => {
		renderBoard();

		act((): void => {
			toolbarProbe().onAddTask();
			toolbarProbe().onImportCsv();
		});
		act((): void => {
			closer(probes.closeCreate)();
			closer(probes.closeImport)();
		});
		expect(probes.createDraft).toBeNull();
		expect(probes.importOpen).toBe(false);

		act((): void => {
			columnsProbe().onSetWipLimit(TODO_ID);
			columnsProbe().onSetWipLimit("no-such-column");
		});
		fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
		await waitFor((): void => {
			expect(screen.queryByLabelText("Most items in the column")).toBeNull();
		});

		act((): void => {
			columnsProbe().cardActions?.onMoveTo?.(OPEN_STORY);
		});
		fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" }));
		await waitFor((): void => {
			expect(screen.queryByRole("dialog")).toBeNull();
		});
	});

	it("follows a moved item to its new feature while the board is narrowed to one, and stays put otherwise", async () => {
		const OTHER_FEATURE = "0199d0c0-0000-7000-8000-0000000000f9";
		renderBoard();

		// Not narrowed: nothing to follow.
		act((): void => {
			onMovedProbe()({ id: OTHER_FEATURE, key: "FEATURE-9", type: "FEATURE", title: "Other" });
		});
		await flushUrlUpdates();
		expect(new URLSearchParams(window.location.search).get("feature")).toBeNull();

		act((): void => {
			probes.rollup?.onSelectFeature(FEATURE_ID);
		});
		await flushUrlUpdates();
		act((): void => {
			onMovedProbe()(null);
			// Under a story whose feature is the one shown: the board stays.
			onMovedProbe()({ id: STORY.id, key: "STORY-1", type: "STORY", title: "Ship the board" });
		});
		await flushUrlUpdates();
		expect(new URLSearchParams(window.location.search).get("feature")).toBe(FEATURE_ID);

		act((): void => {
			onMovedProbe()({ id: OTHER_FEATURE, key: "FEATURE-9", type: "FEATURE", title: "Other" });
		});
		await flushUrlUpdates();
		expect(new URLSearchParams(window.location.search).get("feature")).toBe(OTHER_FEATURE);
	});

	it("shows or hides subtasks from a card, and sends nothing for a column the board no longer holds", async () => {
		renderBoard();

		act((): void => {
			columnsProbe().cardActions?.onToggleSubtasks?.();
		});
		await flushUrlUpdates();
		// Hidden by default, so the card's toggle shows them.
		expect(new URLSearchParams(window.location.search).get("subtasks")).toBe("true");

		act((): void => {
			columnsProbe().onCommit({ [TODO_ID]: [] }, commitMeta("column", "no-such-column", TODO_ID));
		});
		expect(calls("moveColumn")).toEqual([]);
	});
});
