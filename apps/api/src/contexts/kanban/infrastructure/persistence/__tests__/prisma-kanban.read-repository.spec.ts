import { KanbanActivityListQuerySchema, KanbanCommentListQuerySchema, KanbanItemListQuerySchema, KanbanSearchQuerySchema, type KanbanItemType } from "@workspace/shared";
import { beforeEach, describe, expect, it } from "vitest";

import { RecordingPrisma } from "../../../../../../e2e/support/recording-prisma";
import { systemActor, type ActorContext } from "../../../../../platform/application/actor-context";
import { CursorPaginationUnsupportedError } from "../../../../../platform/infrastructure/persistence/persistence.errors";
import { PrismaReadExecutor } from "../../../../../platform/infrastructure/unit-of-work/prisma-read-executor";
import { KANBAN_READ_OPERATION } from "../../../application/ports/kanban.tokens";
import { DOING_ID, NOW, OTHER_STAFF_ID, PLAN_ID, STAFF_ID, TODO_ID } from "../../../application/__tests__/fakes/kanban-scope.fakes";
import { PrismaKanbanReadRepository } from "../prisma-kanban.read-repository";

const EPIC_ID = "0199d0c0-0000-7000-8000-0000000000b1";
const FEATURE_ID = "0199d0c0-0000-7000-8000-0000000000b2";
const STORY_ID = "0199d0c0-0000-7000-8000-0000000000b3";
const TASK_ID = "0199d0c0-0000-7000-8000-0000000000b4";
const OTHER_TASK_ID = "0199d0c0-0000-7000-8000-0000000000b5";
const ROW_ID = "0199d0c0-0000-7000-8000-0000000000c1";
const FILE_ID = "0199d0c0-0000-7000-8000-0000000000f1";
const DUE_AT = 1_793_500_000_000;
const PERSON = { id: STAFF_ID, fullName: "Ann" };
const OTHER_PERSON = { id: OTHER_STAFF_ID, fullName: "Ben" };
const STAFF: ActorContext = {
	kind: "user",
	userId: STAFF_ID,
	sessionId: "session-1",
	tenantId: null,
	isSuperAdmin: true,
	accessScope: "tenant",
	impersonatorUserId: null,
	request: { requestId: "req-1", ip: null, userAgent: null, deviceLabel: null, endpoint: null },
};
const SYSTEM: ActorContext = systemActor(KANBAN_READ_OPERATION, "job", null, "a board read in a test", null);
const NEITHER_BOARD = /neither board/u;

/** One ancestor row as the parent chain selects it. */
function ancestor(
	id: string,
	type: KanbanItemType,
	isDeleted = false,
): { id: string; key: string; type: KanbanItemType; title: string; startAt: bigint | null; dueAt: bigint | null; isDeleted: boolean } {
	return { id, key: `${type}-1`, type, title: `The ${type.toLowerCase()}`, startAt: null, dueAt: null, isDeleted };
}

/** A card row: an execution task in "to do" unless overridden. */
function card(overrides: object = {}): object {
	return {
		id: TASK_ID,
		key: "TASK-1",
		planningColumnId: null,
		executionColumnId: TODO_ID,
		type: "TASK",
		title: "Write the spec",
		description: "",
		priority: "MEDIUM",
		team: "BACKEND",
		labels: [],
		parentId: null,
		startAt: null,
		dueAt: null,
		storyPoints: null,
		progress: 0,
		version: 0,
		createdAt: BigInt(NOW),
		updatedAt: BigInt(NOW),
		owner: PERSON,
		assignee: null,
		parent: null,
		_count: { comments: 2 },
		...overrides,
	};
}

/** A list row in an execution column unless overridden. */
function summary(id: string, overrides: object = {}): object {
	return {
		id,
		key: "TASK-2",
		type: "TASK",
		title: "Another",
		priority: "LOW",
		storyPoints: 3,
		assignee: null,
		planningColumn: null,
		executionColumn: { id: DOING_ID, title: "Doing", state: "IN_PROGRESS" },
		...overrides,
	};
}

const ATTACHMENT_ROW = {
	id: ROW_ID,
	commentId: null,
	kind: "DOCUMENT",
	createdAt: BigInt(NOW),
	file: { id: FILE_ID, originalName: "spec.pdf", mimeType: "application/pdf", sizeBytes: 10, uploadedBy: PERSON },
};

let prisma: RecordingPrisma;
let reads: PrismaKanbanReadRepository;

beforeEach(() => {
	prisma = new RecordingPrisma();
	reads = new PrismaKanbanReadRepository(new PrismaReadExecutor(prisma.transactions()));
});

describe("PrismaKanbanReadRepository.board", () => {
	it("adds each card's file counts, checklist tallies, rollup and blocked flag from four statements", async () => {
		prisma
			.answer("kanbanPlanningColumn.findMany", [
				{
					id: PLAN_ID,
					title: "Ideas",
					stage: "BACKLOG",
					version: 1,
					tasks: [card({ id: EPIC_ID, type: "EPIC", planningColumnId: PLAN_ID, executionColumnId: null, assignee: OTHER_PERSON })],
				},
			])
			.answer("kanbanTaskAttachment.groupBy", [
				{ taskId: EPIC_ID, kind: "DOCUMENT", _count: { _all: 1 } },
				{ taskId: EPIC_ID, kind: "ATTACHMENT", _count: { _all: 2 } },
				{ taskId: EPIC_ID, kind: "ATTACHMENT", _count: { _all: 1 } },
			])
			.answer("kanbanTask.findMany", [
				{ id: EPIC_ID, type: "EPIC", parentId: null, storyPoints: null, planningColumn: { stage: "BACKLOG" }, executionColumn: null },
				{ id: FEATURE_ID, type: "FEATURE", parentId: EPIC_ID, storyPoints: null, planningColumn: { stage: "DELIVERED" }, executionColumn: null },
				{ id: STORY_ID, type: "STORY", parentId: FEATURE_ID, storyPoints: 5, planningColumn: null, executionColumn: { state: "DONE" } },
			])
			.answer("kanbanChecklistItem.groupBy", [
				{ taskId: EPIC_ID, list: "STEPS", isDone: true, _count: { _all: 2 } },
				{ taskId: EPIC_ID, list: "STEPS", isDone: false, _count: { _all: 1 } },
				{ taskId: EPIC_ID, list: "ACCEPTANCE_CRITERIA", isDone: false, _count: { _all: 1 } },
			])
			.answer("kanbanTaskLink.findMany", [{ targetTaskId: EPIC_ID }]);

		const board = await reads.board(STAFF, "PLANNING");

		const [column] = board.columns;
		const [epic] = column?.tasks ?? [];
		expect(column).toMatchObject({ id: PLAN_ID, board: "PLANNING", stage: "BACKLOG" });
		expect(epic).toMatchObject({
			id: EPIC_ID,
			columnId: PLAN_ID,
			assignee: { id: OTHER_STAFF_ID, name: "Ben" },
			counts: { comments: 2, attachments: 3, documents: 1 },
			steps: { done: 2, total: 3 },
			acceptanceCriteria: { done: 0, total: 1 },
			isBlocked: true,
			createdAt: NOW,
		});
	});

	it("reads an execution board, and asks nothing more for one without cards", async () => {
		prisma.answer("kanbanExecutionColumn.findMany", [{ id: TODO_ID, title: "To do", state: "TODO", wipLimit: null, version: 0, tasks: [] }]);

		await expect(reads.board(SYSTEM, "EXECUTION")).resolves.toStrictEqual({
			board: "EXECUTION",
			columns: [{ id: TODO_ID, title: "To do", state: "TODO", wipLimit: null, version: 0, board: "EXECUTION", tasks: [] }],
		});
		expect(prisma.operations().filter((operation: string): boolean => operation.includes("."))).toStrictEqual(["kanbanExecutionColumn.findMany"]);
	});

	it("shows a card's defaults when nothing adds up for it, and names its live ancestors top level first", async () => {
		const chain = {
			...ancestor(STORY_ID, "STORY"),
			startAt: BigInt(NOW),
			dueAt: BigInt(DUE_AT),
			parent: { ...ancestor(FEATURE_ID, "FEATURE", true), parent: { ...ancestor(EPIC_ID, "EPIC"), parent: { ...ancestor(ROW_ID, "EPIC") } } },
		};
		prisma
			.answer("kanbanExecutionColumn.findMany", [
				{ id: TODO_ID, title: "To do", state: "TODO", wipLimit: 3, version: 0, tasks: [card({ parent: chain, parentId: STORY_ID })] },
			])
			.answer("kanbanTaskAttachment.groupBy", [{ taskId: OTHER_TASK_ID, kind: "DOCUMENT", _count: { _all: 1 } }]);

		const board = await reads.board(STAFF, "EXECUTION");

		const [task] = board.columns.flatMap((column) => column.tasks);
		expect(task).toMatchObject({
			counts: { comments: 2, attachments: 0, documents: 0 },
			steps: { done: 0, total: 0 },
			acceptanceCriteria: { done: 0, total: 0 },
			isBlocked: false,
		});
		expect(task?.ancestors.map((item) => item.id)).toStrictEqual([ROW_ID, EPIC_ID, STORY_ID]);
		expect(task?.ancestors.at(-1)).toMatchObject({ startAt: NOW, dueAt: DUE_AT });
	});

	it("stops at an ancestor chain that ends early", async () => {
		prisma.answer("kanbanExecutionColumn.findMany", [
			{ id: TODO_ID, title: "To do", state: "TODO", wipLimit: null, version: 0, tasks: [card({ parent: { ...ancestor(STORY_ID, "STORY"), parent: null } })] },
		]);

		const board = await reads.board(STAFF, "EXECUTION");

		expect(board.columns.flatMap((column) => column.tasks).flatMap((task) => task.ancestors.map((item) => item.id))).toStrictEqual([STORY_ID]);
	});

	it("refuses a card on neither board (the conversion has not run)", async () => {
		prisma.answer("kanbanExecutionColumn.findMany", [{ id: TODO_ID, title: "To do", state: "TODO", wipLimit: null, version: 0, tasks: [card({ executionColumnId: null })] }]);

		await expect(reads.board(STAFF, "EXECUTION")).rejects.toThrow(NEITHER_BOARD);
	});
});

describe("PrismaKanbanReadRepository.task", () => {
	const detail = card({
		assignee: PERSON,
		planningColumn: null,
		executionColumn: { id: TODO_ID, title: "To do", state: "TODO" },
		attachments: [ATTACHMENT_ROW],
		children: [summary(OTHER_TASK_ID, { assignee: OTHER_PERSON, executionColumn: null, planningColumn: { id: PLAN_ID, title: "Ideas", stage: "READY" } })],
		checklist: [
			{ id: ROW_ID, list: "STEPS", title: "First", depth: 0, isDone: true, assignee: PERSON },
			{ id: FILE_ID, list: "STEPS", title: "Second", depth: 1, isDone: false, assignee: null },
			{ id: EPIC_ID, list: "ACCEPTANCE_CRITERIA", title: "Works", isDone: false, depth: 0, assignee: null },
		],
		watchers: [{ user: PERSON }],
		outgoingLinks: [{ id: ROW_ID, sourceTaskId: TASK_ID, targetTaskId: OTHER_TASK_ID, kind: "BLOCKS", target: summary(OTHER_TASK_ID) }],
		incomingLinks: [{ id: FILE_ID, sourceTaskId: OTHER_TASK_ID, targetTaskId: TASK_ID, kind: "BLOCKS", source: summary(OTHER_TASK_ID) }],
	});

	it("reads an item's whole page, its viewer watching it", async () => {
		prisma.answer("kanbanTask.findFirst", detail);

		const task = await reads.task(STAFF, TASK_ID);

		expect(task).toMatchObject({
			id: TASK_ID,
			column: { id: TODO_ID, board: "EXECUTION" },
			children: [{ id: OTHER_TASK_ID, assignee: { id: OTHER_STAFF_ID }, column: { id: PLAN_ID, board: "PLANNING" } }],
			links: [
				{ id: ROW_ID, item: { id: OTHER_TASK_ID } },
				{ id: FILE_ID, item: { id: OTHER_TASK_ID } },
			],
			stepItems: [
				{ id: ROW_ID, isDone: true, assignee: { id: STAFF_ID } },
				{ id: FILE_ID, isDone: false, assignee: null },
			],
			acceptanceCriterionItems: [{ id: EPIC_ID, title: "Works", isDone: false }],
			steps: { done: 1, total: 2 },
			acceptanceCriteria: { done: 0, total: 1 },
			counts: { attachments: 0, documents: 1 },
			watchers: [{ id: STAFF_ID, name: "Ann" }],
			isWatching: true,
			attachments: [{ id: ROW_ID, fileId: FILE_ID, mimeType: "application/pdf", uploadedBy: { id: STAFF_ID } }],
		});
	});

	it("is not watched by a system read or by someone not on the list, and is none when missing", async () => {
		prisma.answer("kanbanTask.findFirst", detail, card({ ...detail, watchers: [{ user: OTHER_PERSON }] }), null);

		await expect(reads.task(SYSTEM, TASK_ID)).resolves.toMatchObject({ isWatching: false });
		await expect(reads.task(STAFF, TASK_ID)).resolves.toMatchObject({ isWatching: false });
		await expect(reads.task(STAFF, TASK_ID)).resolves.toBeNull();
	});

	it("refuses a child on neither board", async () => {
		prisma.answer("kanbanTask.findFirst", card({ ...detail, children: [summary(OTHER_TASK_ID, { executionColumn: null })] }));

		await expect(reads.task(STAFF, TASK_ID)).rejects.toThrow(NEITHER_BOARD);
	});
});

describe("PrismaKanbanReadRepository's lists and lookups", () => {
	it("lists items filtered by type and searched by title", async () => {
		prisma.answer("kanbanTask.count", 1).answer("kanbanTask.findMany", [summary(TASK_ID)]);

		const page = await reads.items(STAFF, KanbanItemListQuerySchema.parse({ search: "spec", filter: { type: { eq: "TASK" } } }));

		expect(page).toMatchObject({ items: [{ id: TASK_ID, column: { board: "EXECUTION" } }], total: 1 });
		const [count] = prisma.argsOf("kanbanTask.count");
		expect(count).toStrictEqual({
			where: {
				AND: [
					{ isDeleted: false, OR: [{ planningColumnId: { not: null } }, { executionColumnId: { not: null } }] },
					{ type: { equals: "TASK" } },
					{ title: { contains: "spec", mode: "insensitive" } },
				],
			},
		});
	});

	it("lists every live item when nothing narrows it, newest first when asked", async () => {
		prisma.answer("kanbanTask.count", 1);

		await reads.items(STAFF, KanbanItemListQuerySchema.parse({ sort: "-createdAt" }));

		const [count] = prisma.argsOf("kanbanTask.count");
		const [rows] = prisma.argsOf("kanbanTask.findMany");
		expect(count).toStrictEqual({ where: { AND: [{ isDeleted: false, OR: [{ planningColumnId: { not: null } }, { executionColumnId: { not: null } }] }] } });
		expect(rows).toMatchObject({ orderBy: [{ createdAt: "desc" }, { id: "desc" }] });
	});

	it("refuses a cursor on the item list, which pages by number only", async () => {
		await expect(reads.items(STAFF, KanbanItemListQuerySchema.parse({ cursor: "abc" }))).rejects.toBeInstanceOf(CursorPaginationUnsupportedError);
	});

	it("ranks an exact key, then key prefixes, then titles, each once, with their live ancestors", async () => {
		const exact = {
			...summary(STORY_ID, { key: "STORY-1", type: "STORY", title: "Checkout" }),
			createdAt: BigInt(NOW),
			parent: { ...ancestor(EPIC_ID, "EPIC"), parent: null },
		};
		const prefixed = { ...summary(TASK_ID, { key: "STORY-12", type: "STORY", title: "Refunds" }), createdAt: BigInt(NOW), parent: null };
		prisma.answer("kanbanTask.findMany", [exact], [exact, prefixed], []);

		const found = await reads.search(STAFF, KanbanSearchQuerySchema.parse({ q: "story-1", type: "STORY" }));

		expect(found.results.map((result) => [result.id, result.match])).toStrictEqual([
			[STORY_ID, "KEY"],
			[TASK_ID, "KEY_PREFIX"],
		]);
		expect(found.results.map((result) => result.ancestors)).toStrictEqual([[{ id: EPIC_ID, key: "EPIC-1", type: "EPIC", title: "The epic" }], []]);
		const [first] = prisma.argsOf("kanbanTask.findMany");
		expect(first).toMatchObject({ where: { AND: [{ type: "STORY" }, { key: { equals: "story-1", mode: "insensitive" } }] } });
	});

	it("searches every level when no type is asked for", async () => {
		await reads.search(STAFF, KanbanSearchQuerySchema.parse({ q: "pay" }));

		const [first] = prisma.argsOf("kanbanTask.findMany");
		expect(first).toMatchObject({ where: { AND: [{ isDeleted: false }, { key: { equals: "pay", mode: "insensitive" } }] } });
		expect(first).not.toHaveProperty("where.AND.0.type");
	});

	it("names live people, and asks nothing for none", async () => {
		prisma.answer("user.findMany", [PERSON]);

		await expect(reads.people(STAFF, [])).resolves.toStrictEqual([]);
		await expect(reads.people(STAFF, [STAFF_ID])).resolves.toStrictEqual([{ id: STAFF_ID, name: "Ann" }]);
		expect(prisma.callsTo("user.findMany")).toHaveLength(1);
	});

	it("pages an item's comments newest first, keyset after the first page, and none for a missing item", async () => {
		const comment = { id: ROW_ID, taskId: TASK_ID, body: "Hi", createdAt: BigInt(NOW), author: PERSON, attachments: [{ ...ATTACHMENT_ROW, commentId: ROW_ID }] };
		prisma.answer("kanbanTask.count", 1, 1, 0).answer("kanbanTaskComment.count", 2).answer("kanbanTaskComment.findMany", [comment]);

		const first = await reads.comments(STAFF, TASK_ID, KanbanCommentListQuerySchema.parse({ limit: "1" }));
		expect(first).toMatchObject({ items: [{ id: ROW_ID, author: { name: "Ann" }, attachments: [{ commentId: ROW_ID }] }], hasNext: true });
		await expect(reads.comments(STAFF, TASK_ID, KanbanCommentListQuerySchema.parse({ limit: "1", cursor: first?.nextCursor }))).resolves.toMatchObject({
			items: [{ id: ROW_ID }],
		});
		await expect(reads.comments(STAFF, TASK_ID, KanbanCommentListQuerySchema.parse({}))).resolves.toBeNull();
		const [, keysetPage] = prisma.argsOf("kanbanTaskComment.findMany");
		expect(keysetPage).toMatchObject({ where: { AND: [{ taskId: TASK_ID }, { OR: [{ createdAt: { lt: BigInt(NOW) } }, { createdAt: BigInt(NOW), id: { lt: ROW_ID } }] }] } });
	});

	it("reads one comment, or none", async () => {
		prisma.answer("kanbanTaskComment.findFirst", { id: ROW_ID, taskId: TASK_ID, body: "Hi", createdAt: BigInt(NOW), author: PERSON, attachments: [] }, null);

		await expect(reads.comment(STAFF, ROW_ID)).resolves.toMatchObject({ id: ROW_ID, body: "Hi" });
		await expect(reads.comment(STAFF, ROW_ID)).resolves.toBeNull();
	});

	it("pages an item's history newest first, keyset after the first page, and none for a missing item", async () => {
		const entry = { id: ROW_ID, taskId: TASK_ID, kind: "UPDATED", field: "TITLE", fromValue: "Old", toValue: "New", createdAt: BigInt(NOW), actor: PERSON };
		prisma.answer("kanbanTask.count", 1, 1, 0).answer("kanbanTaskActivity.count", 2).answer("kanbanTaskActivity.findMany", [entry]);

		const first = await reads.activity(STAFF, TASK_ID, KanbanActivityListQuerySchema.parse({ limit: "1" }));
		expect(first).toMatchObject({ items: [{ id: ROW_ID, from: "Old", to: "New", actor: { id: STAFF_ID } }], hasNext: true });
		await expect(reads.activity(STAFF, TASK_ID, KanbanActivityListQuerySchema.parse({ limit: "1", cursor: first?.nextCursor }))).resolves.toMatchObject({
			items: [{ id: ROW_ID }],
		});
		await expect(reads.activity(STAFF, TASK_ID, KanbanActivityListQuerySchema.parse({}))).resolves.toBeNull();
		const [, keysetPage] = prisma.argsOf("kanbanTaskActivity.findMany");
		expect(keysetPage).toMatchObject({ where: { AND: [{ taskId: TASK_ID }, { OR: [{ createdAt: { lt: BigInt(NOW) } }, { createdAt: BigInt(NOW), id: { lt: ROW_ID } }] }] } });
	});

	it("reads one live attachment and an item's attached file, or none", async () => {
		prisma.answer("kanbanTaskAttachment.findFirst", ATTACHMENT_ROW, null, { id: ROW_ID, file: { id: FILE_ID, originalName: "spec.pdf" } }, null);

		await expect(reads.attachment(STAFF, ROW_ID)).resolves.toMatchObject({ id: ROW_ID, fileName: "spec.pdf", sizeBytes: 10 });
		await expect(reads.attachment(STAFF, ROW_ID)).resolves.toBeNull();
		await expect(reads.attachedFile(STAFF, TASK_ID, ROW_ID)).resolves.toStrictEqual({ attachmentId: ROW_ID, fileId: FILE_ID, fileName: "spec.pdf" });
		await expect(reads.attachedFile(STAFF, TASK_ID, ROW_ID)).resolves.toBeNull();
	});
});
