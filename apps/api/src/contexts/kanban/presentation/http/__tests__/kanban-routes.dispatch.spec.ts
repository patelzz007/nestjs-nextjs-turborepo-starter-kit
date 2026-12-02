import { describeRoutes, sent } from "../../../../../../e2e/support/controller-harness";
import { AddKanbanCommentCommand } from "../../../application/commands/add-kanban-comment/add-kanban-comment.command";
import { AddKanbanLinkCommand } from "../../../application/commands/add-kanban-link/add-kanban-link.command";
import { AttachKanbanFileCommand } from "../../../application/commands/attach-kanban-file/attach-kanban-file.command";
import { CreateKanbanTaskCommand } from "../../../application/commands/create-kanban-task/create-kanban-task.command";
import { DeleteKanbanTaskCommand } from "../../../application/commands/delete-kanban-task/delete-kanban-task.command";
import { ImportKanbanTasksCommand } from "../../../application/commands/import-kanban-tasks/import-kanban-tasks.command";
import { MoveKanbanColumnCommand } from "../../../application/commands/move-kanban-column/move-kanban-column.command";
import { MoveKanbanItemToParentCommand } from "../../../application/commands/move-kanban-item-to-parent/move-kanban-item-to-parent.command";
import { MoveKanbanTaskCommand } from "../../../application/commands/move-kanban-task/move-kanban-task.command";
import { RemoveKanbanAttachmentCommand } from "../../../application/commands/remove-kanban-attachment/remove-kanban-attachment.command";
import { RemoveKanbanLinkCommand } from "../../../application/commands/remove-kanban-link/remove-kanban-link.command";
import { ReviseKanbanTaskCommand } from "../../../application/commands/revise-kanban-task/revise-kanban-task.command";
import { SetKanbanChecklistItemCommand } from "../../../application/commands/set-kanban-checklist-item/set-kanban-checklist-item.command";
import { UpdateKanbanColumnCommand } from "../../../application/commands/update-kanban-column/update-kanban-column.command";
import { WatchKanbanTaskCommand } from "../../../application/commands/watch-kanban-task/watch-kanban-task.command";
import { GetKanbanAttachmentDownloadQuery } from "../../../application/queries/get-kanban-attachment-download/get-kanban-attachment-download.query";
import { ListKanbanPeopleQuery } from "../../../application/queries/list-kanban-people/list-kanban-people.query";
import { PreviewKanbanImportQuery } from "../../../application/queries/preview-kanban-import/preview-kanban-import.query";
import { KanbanController } from "../kanban.controller";

/** What the parameter decorators hand the routes (the routes pass them on, so their shape is the handlers' concern). */
const ACTOR = { kind: "user", userId: "user-1" };
const TASK_ID = "task-1";
const TASK = { taskId: TASK_ID };
const COLUMN = { columnId: "column-1" };
const QUERY = { page: 1 };
const BODY = { title: "Ship the release" };
const DELETED = { success: true };

describeRoutes(KanbanController, "controller", [
	{ handler: "board", args: [ACTOR, { board: "engineering" }], calls: "board", with: [ACTOR, "engineering"] },
	{ handler: "people", args: [ACTOR], calls: "execute", with: [sent(ListKanbanPeopleQuery, { actor: ACTOR })] },
	{ handler: "items", args: [ACTOR, QUERY], calls: "listItems", with: [ACTOR, QUERY] },
	{ handler: "search", args: [ACTOR, { q: "release" }], calls: "search", with: [ACTOR, { q: "release" }] },
	{ handler: "createTask", args: [ACTOR, BODY], calls: "execute", with: [sent(CreateKanbanTaskCommand, { actor: ACTOR, input: BODY })] },
	{ handler: "importTasks", args: [ACTOR, { rows: [] }], calls: "execute", with: [sent(ImportKanbanTasksCommand, { actor: ACTOR, input: { rows: [] } })] },
	{ handler: "previewImport", args: [ACTOR, { rows: [] }], calls: "execute", with: [sent(PreviewKanbanImportQuery, { actor: ACTOR, input: { rows: [] } })] },
	{ handler: "task", args: [ACTOR, TASK], calls: "task", with: [ACTOR, TASK_ID] },
	{ handler: "updateTask", args: [ACTOR, TASK, BODY], calls: "execute", with: [sent(ReviseKanbanTaskCommand, { actor: ACTOR, taskId: TASK_ID, input: BODY })] },
	{ handler: "deleteTask", args: [ACTOR, TASK], calls: "execute", with: [sent(DeleteKanbanTaskCommand, { actor: ACTOR, taskId: TASK_ID })], replies: DELETED },
	{
		handler: "moveTask",
		args: [ACTOR, TASK, { columnId: "column-2" }],
		calls: "execute",
		with: [sent(MoveKanbanTaskCommand, { actor: ACTOR, taskId: TASK_ID, input: { columnId: "column-2" } })],
	},
	{
		handler: "moveToParent",
		args: [ACTOR, TASK, { parentId: "task-0" }],
		calls: "execute",
		with: [sent(MoveKanbanItemToParentCommand, { actor: ACTOR, taskId: TASK_ID, input: { parentId: "task-0" } })],
	},
	{
		handler: "moveColumn",
		args: [ACTOR, COLUMN, { position: 2 }],
		calls: "execute",
		with: [sent(MoveKanbanColumnCommand, { actor: ACTOR, columnId: "column-1", input: { position: 2 } })],
	},
	{
		handler: "updateColumn",
		args: [ACTOR, COLUMN, { name: "Done" }],
		calls: "execute",
		with: [sent(UpdateKanbanColumnCommand, { actor: ACTOR, columnId: "column-1", input: { name: "Done" } })],
	},
	{ handler: "comments", args: [ACTOR, TASK, QUERY], calls: "comments", with: [ACTOR, TASK_ID, QUERY] },
	{
		handler: "addComment",
		args: [ACTOR, TASK, { body: "On it" }],
		calls: "execute",
		with: [sent(AddKanbanCommentCommand, { actor: ACTOR, taskId: TASK_ID, input: { body: "On it" } })],
	},
	{ handler: "activity", args: [ACTOR, TASK, QUERY], calls: "activity", with: [ACTOR, TASK_ID, QUERY] },
	{
		handler: "addLink",
		args: [ACTOR, TASK, { url: "https://example.com" }],
		calls: "execute",
		with: [sent(AddKanbanLinkCommand, { actor: ACTOR, taskId: TASK_ID, input: { url: "https://example.com" } })],
	},
	{
		handler: "removeLink",
		args: [ACTOR, { ...TASK, linkId: "link-1" }],
		calls: "execute",
		with: [sent(RemoveKanbanLinkCommand, { actor: ACTOR, taskId: TASK_ID, linkId: "link-1" })],
	},
	{
		handler: "setChecklistItem",
		args: [ACTOR, { ...TASK, itemId: "item-1" }, { done: true }],
		calls: "execute",
		with: [sent(SetKanbanChecklistItemCommand, { actor: ACTOR, taskId: TASK_ID, itemId: "item-1", input: { done: true } })],
	},
	{ handler: "watch", args: [ACTOR, TASK], calls: "execute", with: [sent(WatchKanbanTaskCommand, { actor: ACTOR, taskId: TASK_ID, watching: true })] },
	{ handler: "unwatch", args: [ACTOR, TASK], calls: "execute", with: [sent(WatchKanbanTaskCommand, { actor: ACTOR, taskId: TASK_ID, watching: false })] },
	{
		handler: "attachFile",
		args: [ACTOR, TASK, { fileId: "file-1" }],
		calls: "execute",
		with: [sent(AttachKanbanFileCommand, { actor: ACTOR, taskId: TASK_ID, input: { fileId: "file-1" } })],
	},
	{
		handler: "removeAttachment",
		args: [ACTOR, { ...TASK, attachmentId: "attachment-1" }],
		calls: "execute",
		with: [sent(RemoveKanbanAttachmentCommand, { actor: ACTOR, taskId: TASK_ID, attachmentId: "attachment-1" })],
		replies: DELETED,
	},
	{
		handler: "attachmentDownload",
		args: [ACTOR, { ...TASK, attachmentId: "attachment-1" }],
		calls: "execute",
		with: [sent(GetKanbanAttachmentDownloadQuery, { actor: ACTOR, taskId: TASK_ID, attachmentId: "attachment-1" })],
	},
]);
