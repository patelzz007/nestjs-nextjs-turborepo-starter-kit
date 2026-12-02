import type { ModuleMetadata, Provider } from "@nestjs/common";

import { notificationProviders } from "../notifications.providers";
import { BullMqBroadcastQueue } from "./broadcast-queues";
import { NotificationsQueueDisabledModule } from "./notifications-queue-disabled.module";
import { BULLMQ_NOTIFICATION_QUEUES, NotificationsQueueModule } from "./notifications-queue.module";

/** The modules and providers notifications' queues are built from. */
export interface NotificationsQueueWiring {
	readonly imports: NonNullable<ModuleMetadata["imports"]>;
	readonly providers: Provider[];
}

/**
 * Notifications' queue wiring for a deployment: BullMQ queues and processors when Redis is configured
 * (`REDIS_URL`); otherwise (local development only) the inline queues, with no worker and email handed off inline.
 */
export function notificationsQueueWiring(redisUrl: string | undefined): NotificationsQueueWiring {
	if (redisUrl === undefined) {
		return { imports: [NotificationsQueueDisabledModule], providers: notificationProviders(false, null, null) };
	}
	return { imports: [NotificationsQueueModule], providers: notificationProviders(true, BULLMQ_NOTIFICATION_QUEUES, BullMqBroadcastQueue) };
}
