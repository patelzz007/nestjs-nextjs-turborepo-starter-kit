import { InjectQueue } from "@nestjs/bullmq";
import { Inject, Injectable, type OnModuleInit } from "@nestjs/common";
import { QUEUE_NAMES, RewardsMaintenanceJobSchema } from "@workspace/shared";

import { TypedConfigService } from "../../../../config/typed-config.service";
import type { MaintenanceSchedulerQueue } from "../../../../platform/infrastructure/jobs/maintenance-scheduler";
import { MaintenanceSchedulerRegistry } from "../../../../platform/infrastructure/jobs/maintenance-scheduler.registry";

const MS_PER_MINUTE = 60_000;
/** Due rewards are published every 10 minutes (the review window itself is 24 hours). */
const AUTO_PUBLISH_INTERVAL_MS = 10 * MS_PER_MINUTE;
const AUTO_PUBLISH_SCHEDULER_ID = "rewards-auto-publish";

/** Registers the repeatable auto-publish job (only when BullMQ is in use). */
@Injectable()
export class RewardsAutoPublishScheduler implements OnModuleInit {
	public constructor(
		@Inject(MaintenanceSchedulerRegistry) private readonly schedulers: Pick<MaintenanceSchedulerRegistry, "add">,
		@Inject(TypedConfigService) private readonly config: Pick<TypedConfigService, "useBullMq">,
		@InjectQueue(QUEUE_NAMES.rewardsAutoPublish) private readonly autoPublishQueue: MaintenanceSchedulerQueue,
	) {}

	public onModuleInit(): void {
		if (!this.config.useBullMq) {
			return;
		}
		this.schedulers.add(this.autoPublishQueue, {
			queueName: QUEUE_NAMES.rewardsAutoPublish,
			schedulerId: AUTO_PUBLISH_SCHEDULER_ID,
			everyMs: AUTO_PUBLISH_INTERVAL_MS,
			jobName: "auto-publish",
			data: RewardsMaintenanceJobSchema.parse({}),
		});
	}
}
