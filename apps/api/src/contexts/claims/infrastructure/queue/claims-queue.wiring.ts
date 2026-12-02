import type { ModuleMetadata } from "@nestjs/common";

import { ClaimsQueueModule } from "./claims-queue.module";

/** The claim-expiry and referrer-credit email workers run on BullMQ: imported only when Redis is configured. */
export function claimsQueueImports(redisUrl: string | undefined): NonNullable<ModuleMetadata["imports"]> {
	return redisUrl === undefined ? [] : [ClaimsQueueModule];
}
