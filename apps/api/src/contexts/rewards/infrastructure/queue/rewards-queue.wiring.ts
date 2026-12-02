import type { ModuleMetadata } from "@nestjs/common";

import { RewardsQueueModule } from "./rewards-queue.module";

/** The reward queue workers run on BullMQ: imported only when Redis is configured. */
export function rewardsQueueImports(redisUrl: string | undefined): NonNullable<ModuleMetadata["imports"]> {
	return redisUrl === undefined ? [] : [RewardsQueueModule];
}
