import type { CreateKanbanTaskInput, KanbanItemType } from "@workspace/shared";
import { describe, expect, it } from "vitest";

import { FixedClock } from "../../../../platform/application/__tests__/fixed-clock";
import { InMemoryUnitOfWork } from "../../../../platform/application/__tests__/fakes/in-memory-unit-of-work";
import type { ActorContext } from "../../../../platform/application/actor-context";
import { NotFoundError } from "../../../../platform/application/errors/app-error";
import { KanbanAttachmentNotFoundError, KanbanTaskNotFoundError, KanbanTaskStaleError } from "../../domain/errors/kanban.errors";
import type { KanbanItemRefRecord, KanbanKeyRepository } from "../../domain/repositories/kanban.repositories";
import { AddKanbanCommentCommand } from "../commands/add-kanban-comment/add-kanban-comment.command";
import { AddKanbanCommentHandler } from "../commands/add-kanban-comment/add-kanban-comment.handler";
import { AddKanbanLinkCommand } from "../commands/add-kanban-link/add-kanban-link.command";
import { AddKanbanLinkHandler } from "../commands/add-kanban-link/add-kanban-link.handler";
import { AttachKanbanFileCommand } from "../commands/attach-kanban-file/attach-kanban-file.command";
import { AttachKanbanFileHandler } from "../commands/attach-kanban-file/attach-kanban-file.handler";
import { DeleteKanbanTaskCommand } from "../commands/delete-kanban-task/delete-kanban-task.command";
import { DeleteKanbanTaskHandler } from "../commands/delete-kanban-task/delete-kanban-task.handler";
import { MoveKanbanItemToParentCommand } from "../commands/move-kanban-item-to-parent/move-kanban-item-to-parent.command";
import { MoveKanbanItemToParentHandler } from "../commands/move-kanban-item-to-parent/move-kanban-item-to-parent.handler";
import { RemoveKanbanLinkCommand } from "../commands/remove-kanban-link/remove-kanban-link.command";
import { RemoveKanbanLinkHandler } from "../commands/remove-kanban-link/remove-kanban-link.handler";
import { ReviseKanbanTaskCommand } from "../commands/revise-kanban-task/revise-kanban-task.command";
import { ReviseKanbanTaskHandler } from "../commands/revise-kanban-task/revise-kanban-task.handler";
import { SetKanbanChecklistItemCommand } from "../commands/set-kanban-checklist-item/set-kanban-checklist-item.command";
import { SetKanbanChecklistItemHandler } from "../commands/set-kanban-checklist-item/set-kanban-checklist-item.handler";
import type { KanbanScope } from "../kanban-scope";
import { GetKanbanAttachmentDownloadHandler } from "../queries/get-kanban-attachment-download/get-kanban-attachment-download.handler";
import { GetKanbanAttachmentDownloadQuery } from "../queries/get-kanban-attachment-download/get-kanban-attachment-download.query";
import { PreviewKanbanImportHandler } from "../queries/preview-kanban-import/preview-kanban-import.handler";
import { PreviewKanbanImportQuery } from "../queries/preview-kanban-import/preview-kanban-import.query";
import { nextKey, withKeys } from "../services/kanban-keys";
import { readTaskDetail } from "../services/kanban-task-detail";
import { assertRevised } from "../services/kanban-task-revision";
import { FakeKanbanAttachmentFiles, FakeKanbanReads, taskDetail } from "./fakes/kanban-read.fakes";
import { FakeKanbanAssignees, fakeKanbanScope, InMemoryKanbanStore, NOW, OTHER_STAFF_ID, PLAN_ID, SequenceIdGenerator, STAFF_ID, TODO_ID } from "./fakes/kanban-scope.fakes";

const NEW_ID = "0199d0c0-0000-7000-8000-0000000000f1";
const FILE_ID = "0199d0c0-0000-7000-8000-0000000000e1";
const OUTSIDER_ID = "0199d0c0-0000-7000-8000-000000000009";
const REQUEST = { requestId: "req-1", ip: null, userAgent: null, deviceLabel: null, endpoint: null };

function staff(): ActorContext {
	return { kind: "user", userId: STAFF_ID, sessionId: "session-1", tenantId: null, isSuperAdmin: false, accessScope: "tenant", impersonatorUserId: null, request: REQUEST };
}

interface Context {
	readonly store: InMemoryKanbanStore;
	readonly scope: KanbanScope;
	readonly uow: InMemoryUnitOfWork<KanbanScope>;
	readonly reads: FakeKanbanReads;
	readonly ids: SequenceIdGenerator;
}

/** A planning feature and an execution story under it, with the scope kept so a test can stand in for a concurrent writer. */
function setup(): Context {
	const store = new InMemoryKanbanStore();
	store.seedTask("feature", PLAN_ID, 0, "FEATURE", { title: "Refunds" });
	store.seedTask("story", TODO_ID, 0, "STORY", { title: "Refund a card", parentId: "feature" });
	const reads = new FakeKanbanReads();
	for (const id of ["feature", "story", "loose"]) {
		reads.tasks.set(id, taskDetail(id));
	}
	const scope = fakeKanbanScope(store);
	return { store, scope, uow: new InMemoryUnitOfWork(scope), reads, ids: new SequenceIdGenerator([NEW_ID]) };
}

/** A key counter that hands out fewer keys than it was asked for. */
class ShortKeys implements KanbanKeyRepository {
	public next(): Promise<readonly string[]> {
		return Promise.resolve([]);
	}
}

/** An id source that fails, as a broken generator would. */
class FailingIds extends SequenceIdGenerator {
	public override next(): string {
		throw new Error("id generator down");
	}
}

const IMPORT_ROW: CreateKanbanTaskInput = {
	columnId: TODO_ID,
	type: "STORY",
	title: "Imported",
	description: "",
	priority: "MEDIUM",
	team: "BACKEND",
	labels: [],
	parentId: "feature",
	assigneeId: null,
	startAt: null,
	dueAt: null,
	storyPoints: null,
	progress: 0,
};

describe("kanban helpers", () => {
	it("throws the error a refused revision is answered with, and nothing for a revision that landed", () => {
		expect(() => {
			assertRevised("story", "revised");
		}).not.toThrow();
		expect(() => {
			assertRevised("story", "stale");
		}).toThrow(KanbanTaskStaleError);
		expect(() => {
			assertRevised("story", "missing");
		}).toThrow(KanbanTaskNotFoundError);
	});

	it("answers not found when the read model doesn't show the changed item", async () => {
		await expect(readTaskDetail(new FakeKanbanReads(), staff(), "story")).rejects.toBeInstanceOf(KanbanTaskNotFoundError);
	});

	it("refuses a counter that hands out too few keys", async () => {
		const type: KanbanItemType = "STORY";
		await expect(nextKey(new ShortKeys(), type)).rejects.toThrow("handed out no key");
		await expect(withKeys(new ShortKeys(), [{ type }])).rejects.toThrow("handed out too few keys");
	});
});

describe("kanban changes racing another writer or a lagging read model", () => {
	it("answers not found when the item was deleted between the board read and the delete", async () => {
		const context = setup();
		context.scope.tasks.softDelete = (): Promise<boolean> => Promise.resolve(false);

		await expect(new DeleteKanbanTaskHandler(context.uow, new FixedClock(NOW)).execute(new DeleteKanbanTaskCommand(staff(), "story"))).rejects.toBeInstanceOf(
			KanbanTaskNotFoundError,
		);
	});

	it("answers not found for a comment the read model cannot show yet, and for linking from an item that is gone", async () => {
		const context = setup();

		await expect(
			new AddKanbanCommentHandler(context.uow, context.reads, context.ids).execute(new AddKanbanCommentCommand(staff(), "story", { body: "Hello", fileIds: [] })),
		).rejects.toBeInstanceOf(NotFoundError);
		await expect(
			new AddKanbanLinkHandler(context.uow, context.reads, context.ids).execute(new AddKanbanLinkCommand(staff(), "missing", { targetTaskId: "story", kind: "RELATES_TO" })),
		).rejects.toBeInstanceOf(KanbanTaskNotFoundError);
	});

	it("removes a link whose other item is gone, naming nobody, and refuses an item that is gone", async () => {
		const context = setup();
		context.store.links.push({ id: "l1", sourceTaskId: "gone", targetTaskId: "story", kind: "BLOCKS", isDeleted: false });
		const handler = new RemoveKanbanLinkHandler(context.uow, context.reads, context.ids, new FixedClock(NOW));

		await handler.execute(new RemoveKanbanLinkCommand(staff(), "story", "l1"));
		expect(context.store.history()).toEqual(["story UNLINKED BLOCKED_BY→∅"]);
		await expect(handler.execute(new RemoveKanbanLinkCommand(staff(), "missing", "l1"))).rejects.toBeInstanceOf(KanbanTaskNotFoundError);
	});

	it("unticks a row, and refuses an item that is gone", async () => {
		const context = setup();
		context.store.seedChecklistRow({ id: "c1", taskId: "story", list: "ACCEPTANCE_CRITERIA", title: "Works", depth: 0, isDone: true, assigneeId: null });
		const handler = new SetKanbanChecklistItemHandler(context.uow, context.reads, context.ids);

		await handler.execute(new SetKanbanChecklistItemCommand(staff(), "story", "c1", { isDone: false }));
		expect(context.store.history()).toEqual(["story UNCHECKED:ACCEPTANCE_CRITERIA ∅→Works"]);
		await expect(handler.execute(new SetKanbanChecklistItemCommand(staff(), "missing", "c1", { isDone: true }))).rejects.toBeInstanceOf(KanbanTaskNotFoundError);
	});

	it("answers a file that attached nothing, or one the read model cannot show, as not found, and refuses an item that is gone", async () => {
		const context = setup();
		const handler = new AttachKanbanFileHandler(context.uow, context.reads, context.ids);

		await expect(handler.execute(new AttachKanbanFileCommand(staff(), "missing", { fileId: FILE_ID }))).rejects.toBeInstanceOf(KanbanTaskNotFoundError);
		context.store.seedFile({ id: FILE_ID });
		await expect(handler.execute(new AttachKanbanFileCommand(staff(), "story", { fileId: FILE_ID }))).rejects.toBeInstanceOf(KanbanAttachmentNotFoundError);
	});

	it("links a live attached file for download, and answers one deleted after it was attached as not found", async () => {
		const context = setup();
		context.reads.attachedFiles.set("att-1", { attachmentId: "att-1", fileId: FILE_ID, fileName: "plan.pdf", taskId: "story" });
		const files = new FakeKanbanAttachmentFiles();
		const handler = new GetKanbanAttachmentDownloadHandler(context.reads, files);

		await expect(handler.execute(new GetKanbanAttachmentDownloadQuery(staff(), "story", "att-1"))).rejects.toBeInstanceOf(KanbanAttachmentNotFoundError);
		files.liveFileIds.add(FILE_ID);
		await expect(handler.execute(new GetKanbanAttachmentDownloadQuery(staff(), "story", "att-1"))).resolves.toMatchObject({
			attachmentId: "att-1",
			fileName: "plan.pdf",
			downloadUrl: `https://files.example/${FILE_ID}`,
		});
	});

	it("checks an imported row against its parent, and lets a failure that isn't a row's refusal through", async () => {
		const context = setup();

		await expect(
			new PreviewKanbanImportHandler(context.uow, new SequenceIdGenerator([NEW_ID]), new FakeKanbanAssignees()).execute(
				new PreviewKanbanImportQuery(staff(), { board: "EXECUTION", tasks: [IMPORT_ROW] }),
			),
		).resolves.toEqual({ rows: 1, importable: 1, problems: [] });
		await expect(
			new PreviewKanbanImportHandler(context.uow, new FailingIds([]), new FakeKanbanAssignees()).execute(
				new PreviewKanbanImportQuery(staff(), { board: "EXECUTION", tasks: [IMPORT_ROW] }),
			),
		).rejects.toThrow("id generator down");
	});
});

describe("moving and revising, as the history records it", () => {
	it("records a parent without a key by its title, and an item that had no parent as none", async () => {
		const context = setup();
		context.store.seedTask("loose", TODO_ID, 0, "STORY", { title: "Loose story", parentId: null });
		const findRefs = context.scope.tasks.findRefs.bind(context.scope.tasks);
		context.scope.tasks.findRefs = async (taskIds: readonly string[]): Promise<readonly KanbanItemRefRecord[]> =>
			(await findRefs(taskIds)).map((ref): KanbanItemRefRecord => (ref.id === "feature" ? { ...ref, key: null } : ref));

		await new MoveKanbanItemToParentHandler(context.uow, context.reads, context.ids).execute(
			new MoveKanbanItemToParentCommand(staff(), "loose", { parentId: "feature", version: 0 }),
		);

		expect(context.store.history()).toEqual(["loose UPDATED:PARENT ∅→Refunds"]);
	});

	it("records an assignee it has no name for by id", async () => {
		const context = setup();
		context.store.seedTask("kept", TODO_ID, 0, "STORY", { assigneeId: OUTSIDER_ID });
		context.reads.tasks.set("kept", taskDetail("kept"));

		await new ReviseKanbanTaskHandler(context.uow, context.reads, context.ids, new FakeKanbanAssignees(), new FixedClock(NOW)).execute(
			new ReviseKanbanTaskCommand(staff(), "kept", { version: 0, assigneeId: OTHER_STAFF_ID }),
		);

		expect(context.store.history()).toEqual([`kept UPDATED:ASSIGNEE ${OUTSIDER_ID}→Carol White`]);
	});

	it("records a newly assigned person it has no name for by id", async () => {
		const context = setup();
		context.store.seedTask("kept", TODO_ID, 0, "STORY", { assigneeId: null });
		context.reads.tasks.set("kept", taskDetail("kept"));

		await new ReviseKanbanTaskHandler(context.uow, context.reads, context.ids, new FakeKanbanAssignees([STAFF_ID, OUTSIDER_ID]), new FixedClock(NOW)).execute(
			new ReviseKanbanTaskCommand(staff(), "kept", { version: 0, assigneeId: OUTSIDER_ID }),
		);

		expect(context.store.history()).toEqual([`kept UPDATED:ASSIGNEE ∅→${OUTSIDER_ID}`]);
	});

	it("records an unassignment as nobody", async () => {
		const context = setup();
		context.store.seedTask("kept", TODO_ID, 0, "STORY", { assigneeId: OTHER_STAFF_ID });
		context.reads.tasks.set("kept", taskDetail("kept"));

		await new ReviseKanbanTaskHandler(context.uow, context.reads, context.ids, new FakeKanbanAssignees(), new FixedClock(NOW)).execute(
			new ReviseKanbanTaskCommand(staff(), "kept", { version: 0, assigneeId: null }),
		);

		expect(context.store.history()).toEqual(["kept UPDATED:ASSIGNEE Carol White→∅"]);
	});
});
