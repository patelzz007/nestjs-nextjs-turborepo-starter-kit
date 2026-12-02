import { DynamicModule, Module } from "@nestjs/common";

import { registerMessagingInfrastructureModule, resolveMessagingOptions } from "@workspace/messaging/nest";

import { getApiConfig } from "../../../config/api-config";
import { OutboxQueueModule } from "../outbox/outbox-queue.module";

import { buildAppMessagingConfig } from "./app-messaging.config";

/**
 * Application messaging entry point.
 * Generic brokers live in `@workspace/messaging`; domain processors stay in feature modules.
 */
@Module({})
export class AppMessagingModule {
	public static register(): DynamicModule {
		return appMessagingModule(getApiConfig().messaging);
	}
}

/** The messaging infrastructure for `messaging` — and, with Redis, the outbox's BullMQ queue. */
export function appMessagingModule(messaging: Parameters<typeof buildAppMessagingConfig>[0]): DynamicModule {
	const options = buildAppMessagingConfig(messaging);
	const infrastructure = registerMessagingInfrastructureModule(options);
	const imports = resolveMessagingOptions(options).redisUrl !== undefined ? [infrastructure, OutboxQueueModule] : [infrastructure];
	return { module: AppMessagingModule, global: true, imports, exports: imports };
}
