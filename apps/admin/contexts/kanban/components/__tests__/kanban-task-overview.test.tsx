// @vitest-environment jsdom
// An item's properties under its title, by level: what its estimate and progress are measured in (an epic's
// points, a story's own estimate, a task counted on its story, a subtask's steps), where its dates come from (its
// own, or its story's), whether it is overdue, its labels and watchers; and the watch button, both ways.
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { ApiError } from "@workspace/client/lib/api/api-request";
import { ClientTestProviders } from "@workspace/client/testing/client-test-providers";
import { epochMs, type KanbanAncestor, type KanbanPerson } from "@workspace/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CAROL, DAN, KANBAN_FIXTURE_NOW, kanbanTaskDetail, STORY_ID } from "@/testing/kanban-test-fixtures";

import { KanbanTaskProperties, KanbanWatchButton } from "../kanban-task-overview";

interface MutationOptions {
	readonly onSuccess: () => void;
	readonly onError: (error: Error) => void;
}

const { sent, toastError } = vi.hoisted(() => ({
	sent: vi.fn<(mutation: string, input: { readonly taskId: string }) => void>(),
	toastError: vi.fn<(message: { readonly title: string; readonly description?: string }) => void>(),
}));

/** How the next mutation ends: done, or refused with this error. */
let outcome: "done" | Error = "done";

function mutationFor(name: string): { readonly useMutation: (options: MutationOptions) => object } {
	return {
		useMutation: (options: MutationOptions): object => ({
			isPending: false,
			mutate: (input: { readonly taskId: string }): void => {
				sent(name, input);
				if (outcome === "done") {
					options.onSuccess();
				} else {
					options.onError(outcome);
				}
			},
		}),
	};
}

vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({ api: { kanban: { watch: mutationFor("watch"), unwatch: mutationFor("unwatch") } } }),
}));
vi.mock("@workspace/ui/components/toast", async (importOriginal) => ({
	...(await importOriginal<typeof import("@workspace/ui/components/toast")>()),
	toastMessage: { success: vi.fn(), error: toastError, info: vi.fn(), warning: vi.fn() },
}));
vi.mock("../../lib/use-kanban-item-update", () => ({ useKanbanItemUpdate: (): (() => Promise<void>) => (): Promise<void> => Promise.resolve() }));

const DAY_MS = 86_400_000;
const STORY_ANCESTOR: KanbanAncestor = {
	id: "0199d0c0-0000-7000-8000-0000000006a1",
	key: "STORY-7",
	type: "STORY",
	title: "Checkout",
	startAt: epochMs(KANBAN_FIXTURE_NOW - 3 * DAY_MS),
	dueAt: epochMs(KANBAN_FIXTURE_NOW - DAY_MS),
};

function watcher(index: number): KanbanPerson {
	return { id: `0199d0c0-0000-7000-8000-0000000007${String(index).padStart(2, "0")}`, name: `Watcher ${String(index)}` };
}

function property(label: string): HTMLElement {
	const term = screen.getByText(label, { selector: "dt, dt *" });
	const row = term.closest("div");
	if (row === null) {
		throw new Error(`No property row for ${label}`);
	}
	return row;
}

function renderProperties(fields: Parameters<typeof kanbanTaskDetail>[0]): void {
	render(<KanbanTaskProperties task={kanbanTaskDetail(fields)} now={KANBAN_FIXTURE_NOW} />, { wrapper: ClientTestProviders });
}

beforeEach((): void => {
	outcome = "done";
});

afterEach((): void => {
	cleanup();
	vi.clearAllMocks();
});

describe("KanbanTaskProperties", () => {
	it("reads an epic: top level, no dates, its points as a tally, no labels or watchers", () => {
		renderProperties({
			type: "EPIC",
			ancestors: [],
			parentId: null,
			startAt: null,
			dueAt: null,
			labels: [],
			watchers: [],
			rollup: { children: { done: 0, total: 0 }, points: { done: 3, total: 8 } },
		});

		expect(within(property("Parent")).getByText("Top level")).toBeTruthy();
		expect(within(property("Dates")).getByText("No dates")).toBeTruthy();
		expect(within(property("Points")).getByLabelText("pts done: 3 of 8")).toBeTruthy();
		expect(within(property("Features done")).getByText("None yet")).toBeTruthy();
		expect(within(property("Labels")).getByText("None")).toBeTruthy();
		expect(within(property("Watchers")).getByText("Nobody yet")).toBeTruthy();
	});

	it("reads an unestimated story with its criteria, overdue while open", () => {
		renderProperties({ storyPoints: null, dueAt: epochMs(KANBAN_FIXTURE_NOW - DAY_MS), startAt: null, ancestors: [], parentId: null });

		expect(within(property("Parent")).getByText("None")).toBeTruthy();
		expect(within(property("Story points")).getByText("Not estimated")).toBeTruthy();
		expect(within(property("Dates")).getByText("Overdue")).toBeTruthy();
		expect(within(property("Criteria met")).getByLabelText("criteria: 1 of 2")).toBeTruthy();
	});

	it("reads a task: counted on its story, dated by its story", () => {
		renderProperties({ type: "TASK", ancestors: [STORY_ANCESTOR], parentId: STORY_ANCESTOR.id });

		expect(within(property("Points")).getByText("Counted on its story")).toBeTruthy();
		expect(within(property("Dates")).getByText("from the story “Checkout”")).toBeTruthy();
		expect(within(property("Parent")).getByRole("link").textContent).toMatch(/Checkout$/u);
	});

	it("reads a subtask's steps, and counts the watchers past the first five", () => {
		renderProperties({
			type: "SUBTASK",
			ancestors: [STORY_ANCESTOR],
			parentId: STORY_ANCESTOR.id,
			steps: { done: 1, total: 4 },
			watchers: [CAROL, DAN, watcher(1), watcher(2), watcher(3), watcher(4), watcher(5)],
		});

		expect(within(property("Steps done")).getByLabelText("steps: 1 of 4")).toBeTruthy();
		expect(within(screen.getByRole("group", { name: "Watchers" })).getByText("+2")).toBeTruthy();
	});
});

describe("KanbanWatchButton", () => {
	it("watches an item the reader does not watch, and stops watching one they do", () => {
		render(<KanbanWatchButton task={kanbanTaskDetail({ isWatching: false })} />, { wrapper: ClientTestProviders });
		fireEvent.click(screen.getByRole("button", { name: /^Watch/u }));
		cleanup();

		render(<KanbanWatchButton task={kanbanTaskDetail({ isWatching: true })} />, { wrapper: ClientTestProviders });
		fireEvent.click(screen.getByRole("button", { name: /^Unwatch/u }));

		expect(sent.mock.calls).toEqual([
			["watch", { taskId: STORY_ID }],
			["unwatch", { taskId: STORY_ID }],
		]);
	});

	it("says when the watch could not change", () => {
		outcome = new ApiError({ message: "down", error: "SERVICE_UNAVAILABLE", statusCode: 503 });
		render(<KanbanWatchButton task={kanbanTaskDetail({ isWatching: false })} />, { wrapper: ClientTestProviders });

		fireEvent.click(screen.getByRole("button", { name: /^Watch/u }));

		expect(toastError).toHaveBeenCalledWith(expect.objectContaining({ title: "Could not change your watch" }));
	});
});
