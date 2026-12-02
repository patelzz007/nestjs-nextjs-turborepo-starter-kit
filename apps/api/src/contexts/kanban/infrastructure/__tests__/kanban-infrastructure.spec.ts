import type { Prisma, StoredFile } from "@prisma/client";
import type { FileDownloadDisposition, FileDownloadResponse, PermissionAction, PermissionResource } from "@workspace/shared";
import { describe, expect, it } from "vitest";

import { storedFile } from "../../../../../e2e/support/file-lifecycle-fakes";
import { RecordingPrisma } from "../../../../../e2e/support/recording-prisma";
import { systemActor, type ActorContext } from "../../../../platform/application/actor-context";
import { InTransactionEventRegistry } from "../../../../platform/application/events/in-transaction-event-registry";
import { TransactionalEventCollector } from "../../../../platform/application/events/transactional-event-collector";
import { ACCOUNT_ERASE_OPERATION } from "../../../../platform/application/personal-data/personal-data-erasure.registry";
import type { AuthorizationKernelPort } from "../../../authorization/public-api";
import { FileCategoryAccessRegistry, FileReferenceGuardRegistry, type StoredFileAccess } from "../../../files/public-api";
import { NOW, STAFF_ID } from "../../application/__tests__/fakes/kanban-scope.fakes";
import { PermissionHoldersKanbanAssignees } from "../adapters/permission-holders-kanban-assignees.adapter";
import { StoredFileKanbanAttachmentFiles } from "../adapters/stored-file-kanban-attachment-files.adapter";
import { UuidKanbanIdGenerator } from "../adapters/uuid-kanban-id-generator";
import { KANBAN_CONVERSION_OPERATION } from "../kanban-conversion.operation";
import { KanbanFileRegistrations } from "../persistence/kanban-file-registrations";
import { KanbanScopeFactory } from "../persistence/kanban-scope.factory";
import { kanbanEraser } from "../personal-data/kanban-erasure";

const FILE_ID = "0199d0c0-0000-7000-8000-0000000000f1";
const DOWNLOAD_URL = "https://storage.test/file";
const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const NOT_CONSULTED = new Error("the kernel is not consulted at registration");

/** Stored-file access over a fixed answer: the file (or none) and the download its status earns. */
function fileAccess(
	file: StoredFile | null,
	download: FileDownloadResponse,
	deleted: string[],
): Pick<StoredFileAccess, "findFile" | "createDownloadUrl" | "deleteStoredFile"> {
	return {
		findFile: (): Promise<StoredFile | null> => Promise.resolve(file),
		createDownloadUrl: (_file: StoredFile, _disposition?: FileDownloadDisposition): Promise<FileDownloadResponse> => Promise.resolve(download),
		deleteStoredFile: (target: StoredFile, actorUserId: string): Promise<void> => {
			deleted.push(`${target.id}:${actorUserId}`);
			return Promise.resolve();
		},
	};
}

describe("kanban's adapters", () => {
	it("lists the holders of READ on KANBAN_TASK as the assignable people", async () => {
		const asked: string[] = [];
		const assignees = new PermissionHoldersKanbanAssignees({
			holdersOf: (_actor: ActorContext, action: PermissionAction, resource: PermissionResource): Promise<readonly string[]> => {
				asked.push(`${action}:${resource}`);
				return Promise.resolve([STAFF_ID]);
			},
		});

		await expect(assignees.assignableUserIds(systemActor(KANBAN_CONVERSION_OPERATION, "job", null, "test", null))).resolves.toStrictEqual([STAFF_ID]);
		expect(asked).toStrictEqual(["READ:KANBAN_TASK"]);
	});

	it("mints UUID v7 row ids", () => {
		expect(new UuidKanbanIdGenerator().next()).toMatch(UUID_V7);
	});

	it("links a live READY file and refuses one that is gone or has no URL", async () => {
		const ready: FileDownloadResponse = { fileId: FILE_ID, status: "READY", downloadUrl: DOWNLOAD_URL, expiresAt: NOW };
		const file = storedFile({ id: FILE_ID, status: "READY" });

		await expect(new StoredFileKanbanAttachmentFiles(fileAccess(file, ready, [])).downloadLink(FILE_ID)).resolves.toStrictEqual({ url: DOWNLOAD_URL, expiresAt: NOW });
		await expect(new StoredFileKanbanAttachmentFiles(fileAccess(null, ready, [])).downloadLink(FILE_ID)).resolves.toBeNull();
		await expect(
			new StoredFileKanbanAttachmentFiles(fileAccess(file, { fileId: FILE_ID, status: "SCANNING", downloadUrl: null, expiresAt: null }, [])).downloadLink(FILE_ID),
		).resolves.toBeNull();
		await expect(
			new StoredFileKanbanAttachmentFiles(fileAccess(file, { fileId: FILE_ID, status: "READY", downloadUrl: DOWNLOAD_URL, expiresAt: null }, [])).downloadLink(FILE_ID),
		).resolves.toBeNull();
	});

	it("deletes a live file on the person's behalf, and reports a file that is already gone", async () => {
		const deleted: string[] = [];
		const ready: FileDownloadResponse = { fileId: FILE_ID, status: "READY", downloadUrl: DOWNLOAD_URL, expiresAt: NOW };

		await expect(new StoredFileKanbanAttachmentFiles(fileAccess(storedFile({ id: FILE_ID }), ready, deleted)).deleteFile(FILE_ID, STAFF_ID)).resolves.toBe(true);
		await expect(new StoredFileKanbanAttachmentFiles(fileAccess(null, ready, deleted)).deleteFile(FILE_ID, STAFF_ID)).resolves.toBe(false);
		expect(deleted).toStrictEqual([`${FILE_ID}:${STAFF_ID}`]);
	});
});

describe("kanban's registrations", () => {
	it("registers the attachment category's access rule, its release on file deletion and its reference guard", () => {
		const handlers = new InTransactionEventRegistry<Prisma.TransactionClient>();
		const guards = new FileReferenceGuardRegistry<Prisma.TransactionClient>();
		const access = new FileCategoryAccessRegistry();
		const kernel: AuthorizationKernelPort = {
			can: () => Promise.reject(NOT_CONSULTED),
			authorize: () => Promise.reject(NOT_CONSULTED),
			explain: () => Promise.reject(NOT_CONSULTED),
		};

		new KanbanFileRegistrations(handlers, guards, access, kernel).onModuleInit();

		expect(handlers.snapshot()).toHaveLength(1);
		expect(guards.deletionScopeFor("KANBAN_TASK_ATTACHMENT")).toBe("system-operation");
		expect(guards.deletionScopeFor("USER_AVATAR")).toBe("actor");
	});

	it("builds the board's repositories on the unit of work's transaction", () => {
		const prisma = new RecordingPrisma();
		const events = new TransactionalEventCollector();

		const scope = new KanbanScopeFactory().create(prisma.client, events);

		expect(scope.events).toBe(events);
		expect(Object.keys(scope)).toStrictEqual(["board", "tasks", "keys", "comments", "attachments", "checklist", "links", "watchers", "activity", "people", "files", "events"]);
	});

	it("names the one-off board conversion's allowlisted operation", () => {
		expect(KANBAN_CONVERSION_OPERATION).toBe("kanban.board.convert");
	});
});

describe("kanban's personal data", () => {
	it("stops the person following tasks (soft-deleted), keeping their work", async () => {
		const prisma = new RecordingPrisma();
		prisma.answer("kanbanTaskWatcher.updateMany", { count: 3 });

		await expect(
			kanbanEraser(prisma.transactions()).erase({ userId: STAFF_ID, email: "ann@acme.test", actor: systemActor(ACCOUNT_ERASE_OPERATION, "job", null, "erasure", null) }),
		).resolves.toBe(3);
		expect(prisma.argsOf("kanbanTaskWatcher.updateMany")).toStrictEqual([{ where: { userId: STAFF_ID, isDeleted: false }, data: { isDeleted: true } }]);
	});
});
