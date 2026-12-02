import type { Prisma } from "@prisma/client";
import { QUEUE_NAMES, type FileUploadRequest, type StorageCdnInvalidationJob, type StorageDeleteJob, type StorageScanJob } from "@workspace/shared";
import { beforeEach, describe, expect, it } from "vitest";

import { InMemoryObjectStorage, storedFile } from "../../../../../../e2e/support/file-lifecycle-fakes";
import { RecordingPrisma } from "../../../../../../e2e/support/recording-prisma";
import { createTestTypedConfig } from "../../../../../../e2e/support/test-api-env";
import type { ActorContext } from "../../../../../platform/application/actor-context";
import type { MaintenanceSchedulerQueue } from "../../../../../platform/infrastructure/jobs/maintenance-scheduler";
import type { MaintenanceSchedulerRegistry } from "../../../../../platform/infrastructure/jobs/maintenance-scheduler.registry";
import type { CdnInvalidationRequest } from "../../../../../platform/infrastructure/storage/domain/cdn-cache.port";
import type { RlsTransactionScope } from "../../../../../platform/infrastructure/unit-of-work/actor-to-rls-context";
import type { TenantTransactionService } from "../../../../../prisma/tenant-transaction.service";
import { CHECKSUM, FakeFileObjectStorage, FILE_ID, ORG_ID, RecordingStorageTaskDispatcher, UPLOADER_ID } from "../../../application/__tests__/fakes/files.fakes";
import type { FileDeletion } from "../../../application/commands/delete-file/file-deletion";
import type { FileReferenceSubject } from "../../../application/ports/file-reference.port";
import type { FileProcessingPort } from "../../../application/ports/file-processing.port";
import { StorageTaskDispatcher } from "../../../application/ports/storage-task-dispatcher.port";
import { FileUploadAlreadyCompletedError } from "../../../domain/errors/files.errors";
import { filesStorageWiring, inlineStorageTaskDispatcher, queuedStorageTaskDispatcher } from "../../files-storage.wiring";
import { SystemOperationStoredFileRows } from "../../persistence/system-operation-stored-file-rows";
import { CdnInvalidationAdapter } from "../cdn-invalidation.adapter";
import { InlineStorageTaskDispatcher } from "../inline-storage-task-dispatcher";
import { QueuedStorageTaskDispatcher, type StorageJobQueue } from "../queued-storage-task-dispatcher";
import { StorageCleanupScheduler } from "../storage-cleanup.scheduler";
import { StoredFileAccess } from "../stored-file-access";

const UPLOAD: FileUploadRequest = { category: "MERCHANT_KYB", fileName: "f.pdf", mimeType: "application/pdf", sizeBytes: 1, checksumSha256: CHECKSUM, tenantId: ORG_ID };
const NOT_SCHEDULED = new Error("the registry schedules after boot");
const QUEUE: MaintenanceSchedulerQueue = {
	getJobSchedulers: () => Promise.reject(NOT_SCHEDULED),
	removeJobScheduler: () => Promise.reject(NOT_SCHEDULED),
	getJobs: () => Promise.reject(NOT_SCHEDULED),
	upsertJobScheduler: () => Promise.reject(NOT_SCHEDULED),
};
/** A BullMQ queue stand-in; the wiring only builds the dispatcher, so nothing is ever added. */
function unusedQueue<T>(): StorageJobQueue<T> {
	return { add: (): Promise<object> => Promise.reject(NOT_SCHEDULED) };
}

/** Records each scan the inline dispatcher asks for. */
class RecordingProcessing implements FileProcessingPort {
	public readonly scans: { readonly fileId: string; readonly finalAttempt: boolean }[] = [];

	public scan(_actor: ActorContext, fileId: string, finalAttempt: boolean): ReturnType<FileProcessingPort["scan"]> {
		this.scans.push({ fileId, finalAttempt });
		return Promise.resolve("READY");
	}

	public applyProcessingResult(): Promise<void> {
		return Promise.reject(new Error("no external worker in these tests"));
	}
}

describe("files' small adapters", () => {
	it("runs scans, deletes and CDN purges inline when there is no queue", async () => {
		const processing = new RecordingProcessing();
		const storage = new FakeFileObjectStorage();
		const purges: CdnInvalidationRequest[] = [];
		const dispatcher = new InlineStorageTaskDispatcher(
			processing,
			storage,
			new CdnInvalidationAdapter({
				invalidate: (request: CdnInvalidationRequest): Promise<void> => {
					purges.push(request);
					return Promise.resolve();
				},
			}),
		);

		await dispatcher.dispatchScan(FILE_ID);
		await dispatcher.redispatchScan(FILE_ID);
		await dispatcher.dispatchPhysicalDelete({ fileId: FILE_ID, provider: "local", container: "local-private-bucket", path: "a.pdf" });
		await dispatcher.dispatchCdnInvalidation({ fileId: FILE_ID, objectKeys: ["a.webp"] });

		expect(processing.scans).toStrictEqual([
			{ fileId: FILE_ID, finalAttempt: true },
			{ fileId: FILE_ID, finalAttempt: true },
		]);
		expect(storage.deleted).toStrictEqual(["a.pdf"]);
		expect(purges).toStrictEqual([{ reference: `file-${FILE_ID}-withdrawal`, objectKeys: ["a.webp"] }]);
	});

	it("registers the hourly stale-upload sweep", () => {
		const added: string[] = [];
		const schedulers: Pick<MaintenanceSchedulerRegistry, "add"> = {
			add: (_queue, definition): void => {
				added.push(`${definition.queueName}:${definition.schedulerId}`);
			},
		};

		new StorageCleanupScheduler(QUEUE, schedulers).onModuleInit();

		expect(added).toStrictEqual([`${QUEUE_NAMES.storageCleanup}:storage-cleanup`]);
	});

	it("queues storage work with Redis, and runs it in the request without", () => {
		const withRedis = filesStorageWiring("redis://localhost:6379");
		const withoutRedis = filesStorageWiring(undefined);
		const config = createTestTypedConfig();

		expect(withRedis.imports).toHaveLength(1);
		expect(withoutRedis.imports).toStrictEqual([]);
		expect([...withRedis.providers, ...withoutRedis.providers]).toMatchObject([{ provide: StorageTaskDispatcher }, { provide: StorageTaskDispatcher }]);
		expect(queuedStorageTaskDispatcher(config, unusedQueue<StorageScanJob>(), unusedQueue<StorageDeleteJob>(), unusedQueue<StorageCdnInvalidationJob>())).toBeInstanceOf(
			QueuedStorageTaskDispatcher,
		);
		expect(inlineStorageTaskDispatcher(new RecordingProcessing(), new FakeFileObjectStorage(), { invalidate: () => Promise.resolve() })).toBeInstanceOf(
			InlineStorageTaskDispatcher,
		);
	});

	it("loads a live file for the processing pipeline under the scan-verdict operation", async () => {
		const prisma = new RecordingPrisma();
		prisma.answer("storedFile.findFirst", storedFile(), null);
		const rows = new SystemOperationStoredFileRows(prisma.transactions());

		await expect(rows.findLive(FILE_ID)).resolves.toMatchObject({ id: FILE_ID });
		await expect(rows.findLive(FILE_ID)).resolves.toBeNull();
		expect(prisma.argsOf("storedFile.findFirst")).toMatchObject([{ where: { id: FILE_ID, isDeleted: false } }, {}]);
	});
});

describe("StoredFileAccess's database paths (archives and downloads: stored-file-access.spec.ts)", () => {
	let prisma: RecordingPrisma;
	let storage: FakeFileObjectStorage;
	let dispatcher: RecordingStorageTaskDispatcher;
	let deleted: FileReferenceSubject[];
	let access: StoredFileAccess;

	/** The caller's own session and the uploader's RLS session, both on the recording client. */
	function sessions(): Pick<TenantTransactionService, "withBoundSession" | "withRlsContext"> {
		return {
			withBoundSession: <T>(_reason: string, work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> => work(prisma.client),
			withRlsContext: <T>(_scope: RlsTransactionScope, work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> => work(prisma.client),
		};
	}

	beforeEach(() => {
		prisma = new RecordingPrisma();
		storage = new FakeFileObjectStorage();
		dispatcher = new RecordingStorageTaskDispatcher();
		deleted = [];
		const deletion: Pick<FileDeletion, "delete"> = {
			delete: (_actor: ActorContext, subject: FileReferenceSubject): Promise<void> => {
				deleted.push(subject);
				return Promise.resolve();
			},
		};
		access = new StoredFileAccess({ config: createTestTypedConfig(), transactions: sessions(), storage, objects: new InMemoryObjectStorage(), dispatcher, deletion });
	});

	it("issues an upload ticket and inserts the pending file on the caller's session", async () => {
		prisma.answer("storedFile.createMany", { count: 1 });

		await expect(access.createUploadUrl(UPLOADER_ID, UPLOAD)).resolves.toMatchObject({ method: "PUT" });
		expect(prisma.argsOf("storedFile.createMany")).toMatchObject([{ data: [{ status: "PENDING", uploadedById: UPLOADER_ID }] }]);
	});

	it("completes an upload under the uploader's session and dispatches its scan", async () => {
		const pending = storedFile({ status: "PENDING", scanStatus: null, expectedChecksum: CHECKSUM });
		prisma.answer("storedFile.findFirst", pending, pending, storedFile({ expectedChecksum: CHECKSUM })).answer("storedFile.updateMany", { count: 1 });

		await expect(access.completeUpload(UPLOADER_ID, FILE_ID, { checksumSha256: CHECKSUM })).resolves.toMatchObject({ file: { id: FILE_ID, status: "SCANNING" } });
		expect(dispatcher.scans).toStrictEqual([FILE_ID]);
	});

	it("refuses to complete an upload another request completed first, or one that is gone", async () => {
		const pending = storedFile({ status: "PENDING", scanStatus: null, expectedChecksum: CHECKSUM });
		prisma.answer("storedFile.findFirst", pending, null, null);

		await expect(access.completeUpload(UPLOADER_ID, FILE_ID, { checksumSha256: CHECKSUM })).rejects.toBeInstanceOf(FileUploadAlreadyCompletedError);
		await expect(access.completeUpload(UPLOADER_ID, FILE_ID, { checksumSha256: CHECKSUM })).rejects.toMatchObject({ code: "FILE_NOT_FOUND" });
	});

	it("reads live files in the caller's transaction or its own session", async () => {
		prisma.answer("storedFile.findMany", [storedFile()]);

		await expect(access.findLiveFiles([FILE_ID], prisma.client)).resolves.toHaveLength(1);
		await expect(access.findLiveFiles([FILE_ID])).resolves.toHaveLength(1);
	});

	it("deletes an already-authorized file through the ordinary deletion", async () => {
		await access.deleteStoredFile(storedFile(), UPLOADER_ID);

		expect(deleted).toStrictEqual([{ fileId: FILE_ID, category: "MERCHANT_KYB", tenantId: ORG_ID }]);
	});
});
