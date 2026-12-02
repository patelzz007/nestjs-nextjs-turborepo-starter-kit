import { getQueueToken } from "@nestjs/bullmq";
import type { ModuleMetadata, Provider } from "@nestjs/common";
import type { StorageCdnInvalidationJob, StorageDeleteJob, StorageScanJob } from "@workspace/shared";

import { TypedConfigService } from "../../../config/typed-config.service";
import type { FileObjectStoragePort } from "../application/ports/file-object-storage.port";
import type { CdnInvalidationPort, FileProcessingPort } from "../application/ports/file-processing.port";
import { CDN_INVALIDATION, FILE_OBJECT_STORAGE, FILE_PROCESSING } from "../application/ports/files.tokens";
import { StorageTaskDispatcher } from "../application/ports/storage-task-dispatcher.port";
import { InlineStorageTaskDispatcher } from "./adapters/inline-storage-task-dispatcher";
import {
	QueuedStorageTaskDispatcher,
	STORAGE_CDN_INVALIDATE_QUEUE,
	STORAGE_DELETE_QUEUE,
	STORAGE_SCAN_QUEUE,
	type StorageJobQueue,
} from "./adapters/queued-storage-task-dispatcher";
import { FilesQueueModule } from "./queue/files-queue.module";

/** The modules and providers the files context's storage work is built from. */
export interface FilesStorageWiring {
	readonly imports: NonNullable<ModuleMetadata["imports"]>;
	readonly providers: Provider[];
}

/** Scans, physical deletes and CDN purges on BullMQ queues (Redis configured). */
export function queuedStorageTaskDispatcher(
	config: Pick<TypedConfigService, "storage">,
	scanQueue: StorageJobQueue<StorageScanJob>,
	deleteQueue: StorageJobQueue<StorageDeleteJob>,
	cdnInvalidationQueue: StorageJobQueue<StorageCdnInvalidationJob>,
): StorageTaskDispatcher {
	return new QueuedStorageTaskDispatcher(config.storage.physicalDeleteDelayMs, scanQueue, deleteQueue, cdnInvalidationQueue);
}

/** The same work run inside the request (no Redis: local development only). */
export function inlineStorageTaskDispatcher(processing: FileProcessingPort, storage: FileObjectStoragePort, cdn: CdnInvalidationPort): StorageTaskDispatcher {
	return new InlineStorageTaskDispatcher(processing, storage, cdn);
}

/**
 * The executor of the files context's storage work for a deployment: BullMQ when Redis is configured (always in
 * production, with the storage workers that inject its queues), in-request otherwise. Never "no executor".
 */
export function filesStorageWiring(redisUrl: string | undefined): FilesStorageWiring {
	if (redisUrl === undefined) {
		return {
			imports: [],
			providers: [{ provide: StorageTaskDispatcher, useFactory: inlineStorageTaskDispatcher, inject: [FILE_PROCESSING, FILE_OBJECT_STORAGE, CDN_INVALIDATION] }],
		};
	}
	return {
		imports: [FilesQueueModule],
		providers: [
			{
				provide: StorageTaskDispatcher,
				useFactory: queuedStorageTaskDispatcher,
				inject: [TypedConfigService, getQueueToken(STORAGE_SCAN_QUEUE), getQueueToken(STORAGE_DELETE_QUEUE), getQueueToken(STORAGE_CDN_INVALIDATE_QUEUE)],
			},
		],
	};
}
