import type { DynamicModule, NestApplicationOptions } from "@nestjs/common";

import type { ObserveConfig } from "./config/api-config.schema";
import { FeatureFlagsQueueModule } from "./contexts/feature-flags/public-api";

/** What Observe adds to the application: its module, and Nest's instrumentation hook. */
export interface ObserveWiring {
	readonly imports: DynamicModule[];
	readonly instrument: NestApplicationOptions["instrument"] | undefined;
}

/**
 * Observe's module and instrument when the validated config enables it (OBSERVE_ENABLED=1, or production, with
 * credentials set), else nothing. The package is imported only when enabled: instrumentation and its agent worker
 * add measurable boot overhead, so development without it never loads it.
 */
export async function observeWiring(config: ObserveConfig | null): Promise<ObserveWiring> {
	if (config === null) {
		return { imports: [], instrument: undefined };
	}
	const { bootstrapObserve } = await import("./observe.bootstrap");
	return bootstrapObserve(config);
}

/** The feature flags maintenance worker runs where BullMQ does (Redis configured), as the claims workers do. */
export function featureFlagsQueueImports(redisUrl: string | undefined): (typeof FeatureFlagsQueueModule)[] {
	return redisUrl === undefined ? [] : [FeatureFlagsQueueModule];
}
