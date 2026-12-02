import { KANBAN_ACTIVITY_VALUE_MAX_LENGTH, KANBAN_TASK_ATTACHMENT_LIMIT } from "@workspace/shared";

import type { BindableFile } from "../../../files/public-api";
import { KanbanAttachmentFileInvalidError, KanbanAttachmentLimitReachedError } from "../../domain/errors/kanban.errors";
import { kanbanAttachmentKindFor } from "../../domain/policies/kanban-attachment-kind.policy";
import type { KanbanScope } from "../kanban-scope";
import type { KanbanIdGenerator } from "../ports/kanban.tokens";
import type { KanbanHistory } from "./kanban-history";

/** Files to attach to an item, uploaded by `uploaderId`, posted with `commentId` (or attached directly: `null`). */
export interface KanbanFileBinding {
	readonly taskId: string;
	readonly uploaderId: string;
	readonly fileIds: readonly string[];
	readonly commentId: string | null;
}

/**
 * Attaches files the caller uploaded to an item, inside the caller's
 * transaction — which has already row-locked the item, so concurrent attaches
 * to it run one at a time and the limit holds. Locks the files (a concurrent
 * delete waits for the binding), requires each to be the caller's own READY
 * `KANBAN_TASK_ATTACHMENT` not attached anywhere yet, records each as a document
 * (PDF) or an attachment (image) from its stored type, and adds it to the
 * item's history. Answers the new attachment ids, in the order given.
 */
export async function attachUploadedFiles(scope: KanbanScope, binding: KanbanFileBinding, ids: KanbanIdGenerator, history: KanbanHistory): Promise<readonly string[]> {
	if (binding.fileIds.length === 0) {
		return [];
	}
	const files = await lockFiles(scope, binding.uploaderId, binding.fileIds);
	const attachable: BindableFile[] = [];
	for (const fileId of binding.fileIds) {
		attachable.push(await requireAttachable(scope, files, fileId));
	}
	await assertRoomFor(scope, binding.taskId, attachable.length);
	const attachmentIds: string[] = [];
	for (const file of attachable) {
		attachmentIds.push(await attach(scope, binding, file, ids, history));
	}
	return attachmentIds;
}

/** {@link attachUploadedFiles} for one file attached directly to the item: the same checks, answering its attachment id. */
export async function attachUploadedFile(
	scope: KanbanScope,
	binding: Omit<KanbanFileBinding, "fileIds" | "commentId">,
	fileId: string,
	ids: KanbanIdGenerator,
	history: KanbanHistory,
): Promise<string> {
	const file = await requireAttachable(scope, await lockFiles(scope, binding.uploaderId, [fileId]), fileId);
	await assertRoomFor(scope, binding.taskId, 1);
	return attach(scope, { ...binding, commentId: null }, file, ids, history);
}

function lockFiles(scope: KanbanScope, uploaderId: string, fileIds: readonly string[]): Promise<readonly BindableFile[]> {
	return scope.files.lockForBinding({ category: "KANBAN_TASK_ATTACHMENT", tenantId: null, uploadedById: uploaderId, fileIds: [...fileIds] });
}

/** The caller's own READY upload, not attached anywhere yet. @throws KanbanAttachmentFileInvalidError */
async function requireAttachable(scope: KanbanScope, files: readonly BindableFile[], fileId: string): Promise<BindableFile> {
	const file = files.find((candidate) => candidate.id === fileId);
	if (file?.status !== "READY" || (await scope.attachments.isFileAttached(file.id))) {
		throw new KanbanAttachmentFileInvalidError(fileId);
	}
	return file;
}

/** @throws KanbanAttachmentLimitReachedError when `count` more would take the item past its limit. */
async function assertRoomFor(scope: KanbanScope, taskId: string, count: number): Promise<void> {
	if ((await scope.attachments.countLive(taskId)) + count > KANBAN_TASK_ATTACHMENT_LIMIT) {
		throw new KanbanAttachmentLimitReachedError(taskId);
	}
}

async function attach(scope: KanbanScope, binding: Omit<KanbanFileBinding, "fileIds">, file: BindableFile, ids: KanbanIdGenerator, history: KanbanHistory): Promise<string> {
	const id = ids.next();
	await scope.attachments.create({ id, taskId: binding.taskId, commentId: binding.commentId, fileId: file.id, kind: kanbanAttachmentKindFor(file.mimeType) });
	history.record(binding.taskId, "ATTACHED", { to: file.originalName.slice(0, KANBAN_ACTIVITY_VALUE_MAX_LENGTH) });
	return id;
}
