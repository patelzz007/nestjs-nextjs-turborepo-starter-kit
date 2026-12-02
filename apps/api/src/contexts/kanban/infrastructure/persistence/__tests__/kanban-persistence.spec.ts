import { KANBAN_ACTIVITY_VALUE_MAX_LENGTH, kanbanItemKey } from "@workspace/shared";
import { beforeEach, describe, expect, it } from "vitest";

import { RecordingPrisma } from "../../../../../../e2e/support/recording-prisma";
import { DOING_ID, NOW, OTHER_STAFF_ID, PLAN_ID, STAFF_ID, TASK_FIELDS, TODO_ID } from "../../../application/__tests__/fakes/kanban-scope.fakes";
import { KanbanBoardArrangement } from "../../../domain/aggregates/kanban-board-arrangement.aggregate";
import { KanbanColumnStaleError, KanbanTaskStaleError } from "../../../domain/errors/kanban.errors";
import type { KanbanStoredLink } from "../../../domain/policies/kanban-link.policy";
import type { NewKanbanItemFields, NewKanbanTask } from "../../../domain/repositories/kanban.repositories";
import { PrismaKanbanActivityRepository, PrismaKanbanPeopleRepository } from "../prisma-kanban-activity.repository";
import { KanbanAttachmentFileScopeFactory } from "../prisma-kanban-attachment-bindings";
import { PrismaKanbanAttachmentRepository } from "../prisma-kanban-attachment.repository";
import { KANBAN_BOARD_LOCK_KEY, PrismaKanbanBoardRepository } from "../prisma-kanban-board.repository";
import { PrismaKanbanChecklistRepository } from "../prisma-kanban-checklist.repository";
import { PrismaKanbanCommentRepository } from "../prisma-kanban-comment.repository";
import { PrismaKanbanKeyRepository } from "../prisma-kanban-key.repository";
import { PrismaKanbanLinkRepository } from "../prisma-kanban-link.repository";
import { PrismaKanbanTaskRepository } from "../prisma-kanban-task.repository";
import { PrismaKanbanWatcherRepository } from "../prisma-kanban-watcher.repository";

const PLAN_TWO_ID = "0199d0c0-0000-7000-8000-0000000000a4";
const EPIC_ID = "0199d0c0-0000-7000-8000-0000000000b1";
const TASK_ID = "0199d0c0-0000-7000-8000-0000000000b2";
const OTHER_TASK_ID = "0199d0c0-0000-7000-8000-0000000000b3";
const ROW_ID = "0199d0c0-0000-7000-8000-0000000000c1";
const FILE_ID = "0199d0c0-0000-7000-8000-0000000000f1";
const DUE_AT = 1_793_500_000_000;

let prisma: RecordingPrisma;

beforeEach(() => {
	prisma = new RecordingPrisma();
});

/** Two planning columns (one epic) and two execution columns (two tasks in "to do"), all at version 0. */
function arrangement(): KanbanBoardArrangement {
	return KanbanBoardArrangement.rehydrate({
		columns: [
			{ id: PLAN_ID, board: "PLANNING", version: 0, tasks: [{ id: EPIC_ID, type: "EPIC", version: 0 }] },
			{ id: PLAN_TWO_ID, board: "PLANNING", version: 0, tasks: [] },
			{
				id: TODO_ID,
				board: "EXECUTION",
				version: 0,
				tasks: [
					{ id: TASK_ID, type: "TASK", version: 0 },
					{ id: OTHER_TASK_ID, type: "TASK", version: 0 },
				],
			},
			{ id: DOING_ID, board: "EXECUTION", version: 0, tasks: [] },
		],
	});
}

describe("PrismaKanbanBoardRepository", () => {
	it("takes the board lock, then reads both boards' live columns into one arrangement", async () => {
		prisma
			.answer("kanbanPlanningColumn.findMany", [{ id: PLAN_ID, version: 2, tasks: [{ id: EPIC_ID, type: "EPIC", version: 1 }] }])
			.answer("kanbanExecutionColumn.findMany", [{ id: TODO_ID, version: 3, tasks: [] }]);

		const board = await new PrismaKanbanBoardRepository(prisma.client).lockForUpdate();

		expect(board.boardOfColumn(PLAN_ID)).toBe("PLANNING");
		expect(board.boardOfColumn(TODO_ID)).toBe("EXECUTION");
		expect(board.columnIdOf(EPIC_ID)).toBe(PLAN_ID);
		const [lock] = prisma.callsTo("$executeRaw");
		expect(prisma.sqlOf("$executeRaw")).toStrictEqual(["SELECT pg_advisory_xact_lock(hashtextextended(?, 0))"]);
		expect(lock).toContain(KANBAN_BOARD_LOCK_KEY);
	});

	it("writes nothing for an arrangement nothing changed", async () => {
		await new PrismaKanbanBoardRepository(prisma.client).saveArrangement(arrangement());

		expect(prisma.operations()).toStrictEqual([]);
	});

	it("writes each board's moved tasks in one statement, then consumes the moved rows' versions", async () => {
		const board = arrangement();
		board.moveTask(EPIC_ID, 0, PLAN_TWO_ID, null);
		board.moveTask(TASK_ID, 0, DOING_ID, null);
		prisma.answer("kanbanTask.updateMany", { count: 1 });

		await new PrismaKanbanBoardRepository(prisma.client).saveArrangement(board);

		const [planning, execution] = prisma.sqlOf("$executeRaw");
		expect(planning).toContain(`SET "planningColumnId"`);
		expect(execution).toContain(`SET "executionColumnId"`);
		expect(prisma.argsOf("kanbanTask.updateMany")).toStrictEqual([
			{ where: { id: EPIC_ID, isDeleted: false, version: 0 }, data: { version: { increment: 1 } } },
			{ where: { id: TASK_ID, isDeleted: false, version: 0 }, data: { version: { increment: 1 } } },
		]);
	});

	it("writes moved columns to both column tables and consumes the column's version on whichever holds it", async () => {
		const board = arrangement();
		board.moveColumn(TODO_ID, 0, DOING_ID);
		prisma.answer("kanbanPlanningColumn.updateMany", { count: 0 }).answer("kanbanExecutionColumn.updateMany", { count: 1 });

		await new PrismaKanbanBoardRepository(prisma.client).saveArrangement(board);

		const [planningColumns, executionColumns] = prisma.sqlOf("$executeRaw");
		expect(planningColumns).toContain(`UPDATE "KanbanPlanningColumn"`);
		expect(executionColumns).toContain(`UPDATE "KanbanExecutionColumn"`);
	});

	it("refuses a move whose task or column changed since the board was read", async () => {
		const taskMoved = arrangement();
		taskMoved.moveTask(TASK_ID, 0, DOING_ID, null);
		await expect(new PrismaKanbanBoardRepository(prisma.client).saveArrangement(taskMoved)).rejects.toBeInstanceOf(KanbanTaskStaleError);

		const columnMoved = arrangement();
		columnMoved.moveColumn(TODO_ID, 0, DOING_ID);
		await expect(new PrismaKanbanBoardRepository(prisma.client).saveArrangement(columnMoved)).rejects.toBeInstanceOf(KanbanColumnStaleError);
	});

	it("names a live column of either board, or none", async () => {
		const repository = new PrismaKanbanBoardRepository(prisma.client);

		prisma.answer("kanbanPlanningColumn.findFirst", { title: "Ideas" });
		await expect(repository.columnTitle(PLAN_ID)).resolves.toBe("Ideas");
		prisma.answer("kanbanPlanningColumn.findFirst", null).answer("kanbanExecutionColumn.findFirst", { title: "Doing" });
		await expect(repository.columnTitle(DOING_ID)).resolves.toBe("Doing");
		prisma.answer("kanbanExecutionColumn.findFirst", null);
		await expect(repository.columnTitle(ROW_ID)).resolves.toBeNull();
	});

	it("sets a WIP limit only at the version the edit was based on", async () => {
		const repository = new PrismaKanbanBoardRepository(prisma.client);
		prisma.answer("kanbanExecutionColumn.updateMany", { count: 1 }, { count: 0 });

		await expect(repository.setWipLimit(DOING_ID, 3, 4)).resolves.toBe(true);
		await expect(repository.setWipLimit(DOING_ID, null, 4)).resolves.toBe(false);
		expect(prisma.argsOf("kanbanExecutionColumn.updateMany")).toStrictEqual([
			{ where: { id: DOING_ID, isDeleted: false, version: 4 }, data: { wipLimit: 3, version: { increment: 1 } } },
			{ where: { id: DOING_ID, isDeleted: false, version: 4 }, data: { wipLimit: null, version: { increment: 1 } } },
		]);
	});
});

describe("PrismaKanbanChecklistRepository", () => {
	const row = { id: ROW_ID, title: "Write it", depth: 0, isDone: false, assigneeId: null, position: 0 };

	it("lists a checklist's live rows top to bottom", async () => {
		prisma.answer("kanbanChecklistItem.findMany", [row]);

		await expect(new PrismaKanbanChecklistRepository(prisma.client).listLive(TASK_ID, "STEPS")).resolves.toStrictEqual([row]);
		expect(prisma.argsOf("kanbanChecklistItem.findMany")).toMatchObject([{ where: { taskId: TASK_ID, list: "STEPS", isDeleted: false } }]);
	});

	it("writes nothing for an empty plan, and removals, updates and creates for a full one", async () => {
		const repository = new PrismaKanbanChecklistRepository(prisma.client);

		await repository.apply(TASK_ID, "STEPS", { creates: [], updates: [], removals: [], changed: false }, STAFF_ID, NOW);
		expect(prisma.operations()).toStrictEqual([]);

		await repository.apply(TASK_ID, "ACCEPTANCE_CRITERIA", { creates: [row], updates: [{ ...row, isDone: true }], removals: [ROW_ID], changed: true }, STAFF_ID, NOW);
		expect(prisma.operations()).toStrictEqual(["kanbanChecklistItem.updateMany", "kanbanChecklistItem.updateMany", "kanbanChecklistItem.createMany"]);
		expect(prisma.argsOf("kanbanChecklistItem.updateMany")).toStrictEqual([
			{
				where: { id: { in: [ROW_ID] }, taskId: TASK_ID, list: "ACCEPTANCE_CRITERIA", isDeleted: false },
				data: { isDeleted: true, deletedAt: BigInt(NOW), deletedBy: STAFF_ID },
			},
			{
				where: { id: ROW_ID, taskId: TASK_ID, list: "ACCEPTANCE_CRITERIA", isDeleted: false },
				data: { title: "Write it", depth: 0, isDone: true, assigneeId: null, position: 0 },
			},
		]);
		expect(prisma.argsOf("kanbanChecklistItem.createMany")).toStrictEqual([{ data: [{ ...row, taskId: TASK_ID, list: "ACCEPTANCE_CRITERIA" }] }]);
	});

	it("finds a live step or criterion, but not a retired subtask row or a missing one", async () => {
		const repository = new PrismaKanbanChecklistRepository(prisma.client);
		prisma.answer(
			"kanbanChecklistItem.findFirst",
			{ id: ROW_ID, list: "STEPS", title: "Write it", isDone: true },
			{ id: ROW_ID, list: "ACCEPTANCE_CRITERIA", title: "It works", isDone: false },
			{ id: ROW_ID, list: "SUBTASKS", title: "Old", isDone: false },
			null,
		);

		await expect(repository.findLive(TASK_ID, ROW_ID)).resolves.toStrictEqual({ id: ROW_ID, list: "STEPS", title: "Write it", isDone: true });
		await expect(repository.findLive(TASK_ID, ROW_ID)).resolves.toStrictEqual({ id: ROW_ID, list: "ACCEPTANCE_CRITERIA", title: "It works", isDone: false });
		await expect(repository.findLive(TASK_ID, ROW_ID)).resolves.toBeNull();
		await expect(repository.findLive(TASK_ID, ROW_ID)).resolves.toBeNull();
	});

	it("ticks a live row", async () => {
		await new PrismaKanbanChecklistRepository(prisma.client).setDone(ROW_ID, true);

		expect(prisma.argsOf("kanbanChecklistItem.updateMany")).toStrictEqual([{ where: { id: ROW_ID, isDeleted: false }, data: { isDone: true } }]);
	});
});

describe("PrismaKanbanTaskRepository", () => {
	const input: NewKanbanItemFields = { ...TASK_FIELDS, columnId: TODO_ID, type: "TASK" };
	const planned: NewKanbanTask = {
		id: EPIC_ID,
		key: "EPIC-1",
		ownerId: STAFF_ID,
		board: "PLANNING",
		position: 0,
		input: { ...input, columnId: PLAN_ID, type: "EPIC", dueAt: DUE_AT },
	};
	const executed: NewKanbanTask = { id: TASK_ID, key: "TASK-1", ownerId: STAFF_ID, board: "EXECUTION", position: 1, input };

	it("stores a new item in its own board's column field, its dates as epoch columns", async () => {
		const repository = new PrismaKanbanTaskRepository(prisma.client);

		await repository.create(planned);
		await repository.createMany([executed]);

		expect(prisma.argsOf("kanbanTask.create")).toMatchObject([
			{ data: { id: EPIC_ID, planningColumnId: PLAN_ID, executionColumnId: null, dueAt: BigInt(DUE_AT), startAt: null } },
		]);
		expect(prisma.argsOf("kanbanTask.createMany")).toMatchObject([{ data: [{ id: TASK_ID, planningColumnId: null, executionColumnId: TODO_ID, dueAt: null }] }]);
	});

	it("reads a live item with its dates as epoch ms, or none", async () => {
		const repository = new PrismaKanbanTaskRepository(prisma.client);
		prisma.answer("kanbanTask.findFirst", { ...TASK_FIELDS, id: TASK_ID, type: "TASK", version: 2, startAt: null, dueAt: BigInt(DUE_AT) }, null);

		await expect(repository.findLive(TASK_ID)).resolves.toMatchObject({ id: TASK_ID, startAt: null, dueAt: DUE_AT });
		await expect(repository.findLive(TASK_ID)).resolves.toBeNull();
	});

	it("reads references only when asked for some", async () => {
		const repository = new PrismaKanbanTaskRepository(prisma.client);
		prisma.answer("kanbanTask.findMany", [{ id: TASK_ID, key: "TASK-1", type: "TASK", title: "Write" }]);

		await expect(repository.findRefs([])).resolves.toStrictEqual([]);
		await expect(repository.findRefs([TASK_ID])).resolves.toHaveLength(1);
		expect(prisma.callsTo("kanbanTask.findMany")).toHaveLength(1);
	});

	it("revises at the expected version, and tells a stale edit from a missing item", async () => {
		const repository = new PrismaKanbanTaskRepository(prisma.client);
		prisma.answer("kanbanTask.updateMany", { count: 1 }, { count: 0 }).answer("kanbanTask.count", 1, 0);

		await expect(repository.revise(TASK_ID, { ...TASK_FIELDS, startAt: NOW, dueAt: DUE_AT }, 2)).resolves.toBe("revised");
		await expect(repository.revise(TASK_ID, TASK_FIELDS, 2)).resolves.toBe("stale");
		await expect(repository.revise(TASK_ID, TASK_FIELDS, 2)).resolves.toBe("missing");
		const [revised] = prisma.argsOf("kanbanTask.updateMany");
		expect(revised).toMatchObject({ where: { id: TASK_ID, isDeleted: false, version: 2 }, data: { startAt: BigInt(NOW), dueAt: BigInt(DUE_AT), version: { increment: 1 } } });
	});

	it("touches, counts children, soft-deletes, locks and checks a live item", async () => {
		const repository = new PrismaKanbanTaskRepository(prisma.client);
		prisma
			.answer("kanbanTask.count", 4)
			.answer("kanbanTask.updateMany", { count: 1 }, { count: 1 }, { count: 0 })
			.answer("$queryRaw", [{ id: TASK_ID }], []);

		await repository.touch(TASK_ID);
		await expect(repository.countLiveChildren(TASK_ID)).resolves.toBe(4);
		await expect(repository.softDelete(TASK_ID, STAFF_ID, NOW)).resolves.toBe(true);
		await expect(repository.softDelete(TASK_ID, STAFF_ID, NOW)).resolves.toBe(false);
		await expect(repository.lockLive(TASK_ID)).resolves.toBe(true);
		await expect(repository.lockLive(TASK_ID)).resolves.toBe(false);
		await expect(repository.existsLive(TASK_ID)).resolves.toBe(true);
		expect(prisma.sqlOf("$queryRaw")).toStrictEqual([
			`SELECT id FROM "KanbanTask" WHERE id = ? AND "isDeleted" = false FOR UPDATE`,
			`SELECT id FROM "KanbanTask" WHERE id = ? AND "isDeleted" = false FOR UPDATE`,
		]);
	});
});

describe("the board's smaller repositories", () => {
	it("appends history rows in one statement, and nothing for none", async () => {
		const repository = new PrismaKanbanActivityRepository(prisma.client);

		await repository.append([]);
		await repository.append([{ id: ROW_ID, taskId: TASK_ID, actorId: STAFF_ID, kind: "UPDATED", field: "TITLE", from: "Old", to: "New" }]);

		expect(prisma.argsOf("kanbanTaskActivity.createMany")).toStrictEqual([
			{ data: [{ id: ROW_ID, taskId: TASK_ID, actorId: STAFF_ID, kind: "UPDATED", field: "TITLE", fromValue: "Old", toValue: "New" }] },
		]);
	});

	it("names live people, and asks nothing for none", async () => {
		const repository = new PrismaKanbanPeopleRepository(prisma.client);
		prisma.answer("user.findMany", [{ id: STAFF_ID, fullName: "Ann" }]);

		await expect(repository.namesOf([])).resolves.toStrictEqual(new Map());
		await expect(repository.namesOf([STAFF_ID, OTHER_STAFF_ID])).resolves.toStrictEqual(new Map([[STAFF_ID, "Ann"]]));
		expect(prisma.callsTo("user.findMany")).toHaveLength(1);
	});

	it("counts and stores attachments", async () => {
		const repository = new PrismaKanbanAttachmentRepository(prisma.client);
		prisma.answer("kanbanTaskAttachment.count", 2, 0);

		await expect(repository.countLive(TASK_ID)).resolves.toBe(2);
		await expect(repository.isFileAttached(FILE_ID)).resolves.toBe(false);
		await repository.create({ id: ROW_ID, taskId: TASK_ID, commentId: null, fileId: FILE_ID, kind: "DOCUMENT" });
		expect(prisma.argsOf("kanbanTaskAttachment.create")).toStrictEqual([{ data: { id: ROW_ID, taskId: TASK_ID, commentId: null, fileId: FILE_ID, kind: "DOCUMENT" } }]);
	});

	it("stores a comment", async () => {
		await new PrismaKanbanCommentRepository(prisma.client).create({ id: ROW_ID, taskId: TASK_ID, authorId: STAFF_ID, body: "Looks good" });

		expect(prisma.argsOf("kanbanTaskComment.create")).toStrictEqual([{ data: { id: ROW_ID, taskId: TASK_ID, authorId: STAFF_ID, body: "Looks good" } }]);
	});

	it("hands out the next keys of a level from its counter, and none for zero", async () => {
		const repository = new PrismaKanbanKeyRepository(prisma.client);
		prisma.answer("kanbanLevelCounter.upsert", { lastNumber: 7 });

		await expect(repository.next("TASK", 0)).resolves.toStrictEqual([]);
		await expect(repository.next("TASK", 2)).resolves.toStrictEqual([kanbanItemKey("TASK", 6), kanbanItemKey("TASK", 7)]);
		expect(prisma.argsOf("kanbanLevelCounter.upsert")).toStrictEqual([
			{ where: { level: "TASK" }, create: { level: "TASK", lastNumber: 2 }, update: { lastNumber: { increment: 2 } }, select: { lastNumber: true } },
		]);
	});

	it("finds a conflicting blocking link either way round, and a relating link either way round", async () => {
		const repository = new PrismaKanbanLinkRepository(prisma.client);
		prisma.answer("kanbanTaskLink.count", 1, 0);
		const forward = { sourceTaskId: TASK_ID, targetTaskId: OTHER_TASK_ID };
		const reverse = { sourceTaskId: OTHER_TASK_ID, targetTaskId: TASK_ID };

		await expect(repository.conflictsWith({ ...forward, kind: "BLOCKS" })).resolves.toBe(true);
		await expect(repository.conflictsWith({ ...forward, kind: "RELATES_TO" })).resolves.toBe(false);
		expect(prisma.argsOf("kanbanTaskLink.count")).toStrictEqual([
			{
				where: {
					isDeleted: false,
					OR: [
						{ ...forward, kind: "BLOCKS" },
						{ ...reverse, kind: "BLOCKS" },
					],
				},
			},
			{
				where: {
					isDeleted: false,
					OR: [
						{ ...forward, kind: "RELATES_TO" },
						{ ...reverse, kind: "RELATES_TO" },
					],
				},
			},
		]);
	});

	it("creates, finds and soft-deletes a link", async () => {
		const repository = new PrismaKanbanLinkRepository(prisma.client);
		const link: KanbanStoredLink = { sourceTaskId: TASK_ID, targetTaskId: OTHER_TASK_ID, kind: "BLOCKS" };
		prisma.answer("kanbanTaskLink.findFirst", { id: ROW_ID, ...link });

		await repository.create(ROW_ID, link);
		await expect(repository.findLiveOfTask(TASK_ID, ROW_ID)).resolves.toStrictEqual({ id: ROW_ID, ...link });
		await repository.softDelete(ROW_ID, STAFF_ID, NOW);
		expect(prisma.argsOf("kanbanTaskLink.updateMany")).toStrictEqual([
			{ where: { id: ROW_ID, isDeleted: false }, data: { isDeleted: true, deletedAt: BigInt(NOW), deletedBy: STAFF_ID } },
		]);
	});

	it("watches and unwatches an item", async () => {
		const repository = new PrismaKanbanWatcherRepository(prisma.client);
		prisma.answer("kanbanTaskWatcher.count", 1).answer("kanbanTaskWatcher.updateMany", { count: 1 }, { count: 0 });

		await expect(repository.isWatching(TASK_ID, STAFF_ID)).resolves.toBe(true);
		await repository.watch(ROW_ID, TASK_ID, STAFF_ID);
		await expect(repository.unwatch(TASK_ID, STAFF_ID, STAFF_ID, NOW)).resolves.toBe(true);
		await expect(repository.unwatch(TASK_ID, STAFF_ID, STAFF_ID, NOW)).resolves.toBe(false);
		expect(prisma.argsOf("kanbanTaskWatcher.create")).toStrictEqual([{ data: { id: ROW_ID, taskId: TASK_ID, userId: STAFF_ID } }]);
	});
});

describe("the board's attachment bindings (files transaction)", () => {
	it("does nothing for a file no item has attached", async () => {
		await new KanbanAttachmentFileScopeFactory().create(prisma.client).attachmentBindings.releaseFile(FILE_ID, STAFF_ID, NOW);

		expect(prisma.operations()).toStrictEqual(["kanbanTaskAttachment.findMany"]);
	});

	it("releases the attachments and names the person in each item's history, its file name cut to fit", async () => {
		const longName = "n".repeat(KANBAN_ACTIVITY_VALUE_MAX_LENGTH + 1);
		prisma.answer("kanbanTaskAttachment.findMany", [{ taskId: TASK_ID, file: { originalName: longName } }]).answer("user.count", 1);

		await new KanbanAttachmentFileScopeFactory().create(prisma.client).attachmentBindings.releaseFile(FILE_ID, STAFF_ID, NOW);

		expect(prisma.argsOf("kanbanTaskAttachment.updateMany")).toStrictEqual([
			{ where: { fileId: FILE_ID, isDeleted: false }, data: { isDeleted: true, deletedAt: BigInt(NOW), deletedBy: STAFF_ID } },
		]);
		expect(prisma.argsOf("kanbanTaskActivity.createMany")).toStrictEqual([
			{ data: [{ taskId: TASK_ID, actorId: STAFF_ID, kind: "DETACHED", toValue: longName.slice(0, KANBAN_ACTIVITY_VALUE_MAX_LENGTH) }] },
		]);
	});

	it("releases the attachments without a history entry when no person deleted the file", async () => {
		prisma.answer("kanbanTaskAttachment.findMany", [{ taskId: TASK_ID, file: { originalName: "a.pdf" } }]).answer("user.count", 0);

		await new KanbanAttachmentFileScopeFactory().create(prisma.client).attachmentBindings.releaseFile(FILE_ID, STAFF_ID, NOW);

		expect(prisma.callsTo("kanbanTaskAttachment.updateMany")).toHaveLength(1);
		expect(prisma.callsTo("kanbanTaskActivity.createMany")).toStrictEqual([]);
	});
});
