// Fixtures for the Kanban board's component tests: a story under a feature, its column, a child task and a
// person. Each is parsed by the shared schema the API answers with, so a fixture the contract would refuse
// fails here first. (Pure model fixtures for lib/ tests live in contexts/kanban/lib/__tests__/kanban-fixtures.ts.)

import { KanbanTaskDetailSchema, type KanbanAncestor, type KanbanPerson, type KanbanTaskDetail } from "@workspace/shared";

export const KANBAN_FIXTURE_NOW = 1_792_000_000_000;

export const CAROL: KanbanPerson = { id: "0199d0c0-0000-7000-8000-000000000001", name: "Carol White" };
export const DAN: KanbanPerson = { id: "0199d0c0-0000-7000-8000-000000000002", name: "Dan Brown" };

export const TODO_COLUMN: KanbanTaskDetail["column"] = { id: "0199d0c0-0000-7000-8000-0000000000a1", board: "EXECUTION", title: "To Do", state: "TODO" };
export const FEATURE_ANCESTOR: KanbanAncestor = {
	id: "0199d0c0-0000-7000-8000-0000000000b1",
	key: "FEATURE-3",
	type: "FEATURE",
	title: "Staff boards",
	startAt: null,
	dueAt: null,
};
export const STORY_ID = "0199d0c0-0000-7000-8000-0000000000c1";

/** STORY-12 "Ship the board", in To Do under FEATURE-3; `fields` change what one test needs. */
export function kanbanTaskDetail(fields: Partial<KanbanTaskDetail> = {}): KanbanTaskDetail {
	return KanbanTaskDetailSchema.parse({
		id: STORY_ID,
		key: "STORY-12",
		columnId: TODO_COLUMN.id,
		type: "STORY",
		title: "Ship the board",
		description: "Drag and drop",
		priority: "HIGH",
		team: "QA",
		labels: ["kanban"],
		parentId: FEATURE_ANCESTOR.id,
		ancestors: [FEATURE_ANCESTOR],
		startAt: KANBAN_FIXTURE_NOW,
		dueAt: KANBAN_FIXTURE_NOW + 86_400_000,
		storyPoints: 5,
		progress: 30,
		owner: CAROL,
		assignee: CAROL,
		rollup: { children: { done: 1, total: 2 }, points: { done: 5, total: 8 } },
		steps: { done: 0, total: 0 },
		acceptanceCriteria: { done: 1, total: 2 },
		isBlocked: false,
		counts: { comments: 0, attachments: 0, documents: 0 },
		version: 2,
		createdAt: KANBAN_FIXTURE_NOW,
		updatedAt: KANBAN_FIXTURE_NOW,
		column: TODO_COLUMN,
		children: [],
		links: [],
		stepItems: [],
		acceptanceCriterionItems: [
			{ id: "0199d0c0-0000-7000-8000-0000000000e7", title: "Cards move between columns", isDone: true },
			{ id: "0199d0c0-0000-7000-8000-0000000000e8", title: "Order survives a reload", isDone: false },
		],
		watchers: [CAROL],
		isWatching: true,
		attachments: [],
		...fields,
	});
}
