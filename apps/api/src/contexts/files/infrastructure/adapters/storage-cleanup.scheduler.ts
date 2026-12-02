import { InjectQueue } from "@nestjs/bullmq";
import { Inject, Injectable, type OnModuleInit } from "@nestjs/common";
import { QUEUE_NAMES, StorageCleanupJobSchema } from "@workspace/shared";

import type { MaintenanceSchedulerQueue } from "../../../../platform/infrastructure/jobs/maintenance-scheduler";
import { MaintenanceSchedulerRegistry } from "../../../../platform/infrastructure/jobs/maintenance-scheduler.registry";

const MS_PER_MINUTE = 60_000;
/** The stale-upload sweep runs hourly. */
const STORAGE_CLEANUP_INTERVAL_MS = 60 * MS_PER_MINUTE;
const STORAGE_CLEANUP_SCHEDULER_ID = "storage-cleanup";

/** Registers the hourly stale-upload sweep. */
@Injectable()
export class StorageCleanupScheduler implements OnModuleInit {
	public constructor(
		@InjectQueue(QUEUE_NAMES.storageCleanup) private readonly cleanupQueue: MaintenanceSchedulerQueue,
		@Inject(MaintenanceSchedulerRegistry) private readonly schedulers: Pick<MaintenanceSchedulerRegistry, "add">,
	) {}

	public onModuleInit(): void {
		this.schedulers.add(this.cleanupQueue, {
			queueName: QUEUE_NAMES.storageCleanup,
			schedulerId: STORAGE_CLEANUP_SCHEDULER_ID,
			everyMs: STORAGE_CLEANUP_INTERVAL_MS,
			jobName: "cleanup-stale-uploads",
			data: StorageCleanupJobSchema.parse({}),
		});
	}
}
