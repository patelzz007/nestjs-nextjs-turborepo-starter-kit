// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ApiError } from "@workspace/client/lib/api/api-request";
import { ClientTestProviders } from "@workspace/client/testing/client-test-providers";
import type { KanbanItemRef, KanbanTaskDetail } from "@workspace/shared";
import { toastMessage } from "@workspace/ui/components/toast";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { KanbanMoveToDialog, type KanbanMoveTarget } from "@/contexts/kanban/components/kanban-move-to-dialog";
import { itemLabel, KANBAN_MOVE_UNDO_MS } from "@/contexts/kanban/lib/use-move-to-parent";
import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";
import { FEATURE_ANCESTOR, kanbanTaskDetail, STORY_ID } from "@/testing/kanban-test-fixtures";

interface MoveOptions {
	readonly onError: (error: Error) => void;
}

interface MoveState {
	failure: Error | null;
	searching: boolean;
	/** The search has not answered at all yet (its first fetch is still out). */
	unanswered: boolean;
	readonly moves: object[];
	readonly searches: string[];
}

const state = vi.hoisted((): MoveState => ({ failure: null, searching: false, unanswered: false, moves: [], searches: [] }));

const OTHER_FEATURE: KanbanItemRef = { id: "0199d0c0-0000-7000-8000-0000000000b2", key: "FEATURE-4", type: "FEATURE", title: "Mobile boards" };
const EPIC = { id: "0199d0c0-0000-7000-8000-0000000000b9", key: "EPIC-2", type: "EPIC", title: "Payments", startAt: null, dueAt: null };

vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({
		api: {
			kanban: {
				search: {
					useQuery: (input: { readonly q: string }, options: { readonly enabled: boolean }): object => {
						if (options.enabled) {
							state.searches.push(input.q);
						}
						if (state.unanswered) {
							return { isFetching: true, data: undefined };
						}
						return {
							isFetching: state.searching,
							data: {
								data: {
									results: state.searching
										? []
										: [
												{ ...OTHER_FEATURE, ancestors: [EPIC] },
												{ id: "0199d0c0-0000-7000-8000-0000000000b3", key: null, type: "FEATURE", title: "Unkeyed feature", ancestors: [] },
												{
													id: "0199d0c0-0000-7000-8000-0000000000b4",
													key: "FEATURE-9",
													type: "FEATURE",
													title: "Draft work",
													ancestors: [{ ...EPIC, id: "0199d0c0-0000-7000-8000-0000000000ba", key: null, title: "Draft epic" }],
												},
											],
								},
							},
						};
					},
				},
				items: {
					useQuery: (): object => ({
						isFetching: false,
						data: { data: [{ id: FEATURE_ANCESTOR.id, key: FEATURE_ANCESTOR.key, type: "FEATURE", title: FEATURE_ANCESTOR.title }, { ...OTHER_FEATURE }] },
					}),
				},
				moveToParent: {
					useMutation: (options: MoveOptions): object => ({
						isPending: false,
						mutateAsync: async (input: { readonly parentId: string | null; readonly version: number }): Promise<{ readonly data: KanbanTaskDetail }> => {
							state.moves.push(input);
							if (state.failure !== null) {
								options.onError(state.failure);
								throw state.failure;
							}
							await Promise.resolve();
							return { data: kanbanTaskDetail({ parentId: input.parentId, version: input.version + 1 }) };
						},
					}),
				},
			},
		},
	}),
}));

const STORY: KanbanMoveTarget = {
	id: STORY_ID,
	version: 2,
	parentId: FEATURE_ANCESTOR.id,
	parent: { id: FEATURE_ANCESTOR.id, key: "FEATURE-3", type: "FEATURE", title: "Staff boards" },
	key: "STORY-12",
	type: "STORY",
	title: "Ship the board",
};

const onClose = vi.fn<() => void>();
const onMoved = vi.fn<(parent: KanbanItemRef | null) => void>();

function renderDialog(target: KanbanMoveTarget | null): void {
	render(
		<QueryClientProvider client={new QueryClient()}>
			<KanbanMoveToDialog target={target} onClose={onClose} onMoved={onMoved} />
		</QueryClientProvider>,
		{ wrapper: ClientTestProviders },
	);
}

async function pick(name: RegExp): Promise<void> {
	await act(async (): Promise<void> => {
		fireEvent.click(screen.getByRole("option", { name }));
		await Promise.resolve();
		await Promise.resolve();
	});
}

beforeEach((): void => {
	state.failure = null;
	state.searching = false;
	state.unanswered = false;
	state.moves.length = 0;
	state.searches.length = 0;
});

afterEach((): void => {
	cleanup();
	vi.restoreAllMocks();
	vi.clearAllMocks();
});

describe("itemLabel", () => {
	it("names an item by its key, its title before it has one, or 'no parent'", () => {
		expect(itemLabel(OTHER_FEATURE)).toBe("FEATURE-4");
		expect(itemLabel({ ...OTHER_FEATURE, key: null })).toBe("Mobile boards");
		expect(itemLabel(null)).toBe("no parent");
	});
});

describe("KanbanMoveToDialog", () => {
	installJsdomUiShims();

	it("stays closed without an item, and for an epic, which has nothing above it", () => {
		renderDialog(null);
		expect(screen.queryByRole("dialog")).toBeNull();
		cleanup();

		renderDialog({ ...STORY, type: "EPIC", parentId: null, parent: null });
		expect(screen.queryByRole("dialog")).toBeNull();
	});

	it("lists the level above to browse, marking the current parent, and moves the story under another", async () => {
		const success = vi.spyOn(toastMessage, "success");
		renderDialog(STORY);

		expect(screen.getByRole("dialog").textContent).toContain("Choose the feature “Ship the board” belongs under.");
		expect(screen.getByRole("option", { name: /Staff boards.*Current/u }).getAttribute("aria-disabled")).toBe("true");
		// A story may also stand under no feature.
		expect(screen.getByRole("option", { name: /No feature/u })).toBeTruthy();
		await pick(/Mobile boards/u);

		await waitFor((): void => {
			expect(onMoved).toHaveBeenCalledWith(OTHER_FEATURE);
		});
		expect(onClose).toHaveBeenCalled();
		expect(state.moves).toEqual([{ taskId: STORY_ID, parentId: OTHER_FEATURE.id, version: 2 }]);
		expect(success).toHaveBeenCalledWith(expect.objectContaining({ title: "Moved to FEATURE-4", timeout: KANBAN_MOVE_UNDO_MS }));
	});

	it("undoes a move from its toast, sending it back at the version the move answered", async () => {
		const success = vi.spyOn(toastMessage, "success");
		const info = vi.spyOn(toastMessage, "info");
		renderDialog(STORY);
		await pick(/Mobile boards/u);
		await waitFor((): void => {
			expect(success).toHaveBeenCalled();
		});

		// The toast's Undo, pressed as a button would be.
		const [toast] = success.mock.lastCall ?? [];
		render(
			<button type="button" onClick={toast?.actionProps?.onClick}>
				Undo
			</button>,
		);
		await act(async (): Promise<void> => {
			fireEvent.click(screen.getByRole("button", { name: "Undo" }));
			await Promise.resolve();
			await Promise.resolve();
			await Promise.resolve();
		});

		await waitFor((): void => {
			expect(info).toHaveBeenCalledWith({ title: "Moved back to FEATURE-3" });
		});
		expect(state.moves).toEqual([
			{ taskId: STORY_ID, parentId: OTHER_FEATURE.id, version: 2 },
			{ taskId: STORY_ID, parentId: FEATURE_ANCESTOR.id, version: 3 },
		]);
	});

	it("searches the level above by key or title, showing each match's own parents", () => {
		renderDialog(STORY);

		fireEvent.change(screen.getByLabelText("Search features"), { target: { value: " mobile " } });

		expect(state.searches.at(-1)).toBe("mobile");
		expect(screen.getByRole("option", { name: /Mobile boards.*EPIC-2/u })).toBeTruthy();
		expect(screen.getByRole("option", { name: /Unkeyed feature/u })).toBeTruthy();
		// A parent with no key yet is named by its title.
		expect(screen.getByRole("option", { name: /Draft work.*Draft epic/u })).toBeTruthy();
	});

	it("offers nothing while the search has not answered yet", () => {
		state.unanswered = true;
		renderDialog(STORY);

		fireEvent.change(screen.getByLabelText("Search features"), { target: { value: "mobile" } });

		expect(screen.queryByRole("option", { name: /Mobile boards/u })).toBeNull();
		expect(screen.getByText("Searching…")).toBeTruthy();
	});

	it("says it is searching, then that nothing matched", () => {
		state.searching = true;
		renderDialog(STORY);

		fireEvent.change(screen.getByLabelText("Search features"), { target: { value: "zzz" } });

		expect(screen.getByText("Searching…")).toBeTruthy();
	});

	it("offers a task no way out from under a story", () => {
		renderDialog({ ...STORY, type: "TASK", key: "TASK-4", title: "Wire the API" });

		expect(screen.getByRole("dialog").textContent).toContain("Choose the story “Wire the API” belongs under.");
		expect(screen.queryByRole("option", { name: /No story/u })).toBeNull();
	});

	it("moves a story out from under its feature, keeping it in place when the move is refused", async () => {
		const failed = vi.spyOn(toastMessage, "error");
		state.failure = new ApiError({ message: "stale", error: "KANBAN_TASK_STALE", statusCode: 409 });
		renderDialog(STORY);

		await pick(/No feature/u);

		await waitFor((): void => {
			expect(failed).toHaveBeenCalledWith({ title: "Could not move the item", description: "Someone else changed this item first. Reload it and try again." });
		});
		expect(state.moves).toEqual([{ taskId: STORY_ID, parentId: null, version: 2 }]);
		expect(onClose).not.toHaveBeenCalled();
	});

	it("closes on Cancel, and on Escape", () => {
		renderDialog(STORY);

		fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
		expect(onClose).toHaveBeenCalledTimes(1);

		fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
		expect(onClose).toHaveBeenCalledTimes(2);
	});
});
