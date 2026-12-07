import { LoggingModule, type LogFields, type LogFieldsSource, type MemoryMonitorOptions } from "@kit/logging";
import type { DynamicModule } from "@nestjs/common";

import { TypedConfigService } from "../../../config/typed-config.service";
import { RequestContextService, type RequestLogFields } from "../context/request-context";

/**
 * The request context as `@kit/logging`'s field source: the request's fields, copied into a plain record.
 *
 * **How to use:** `new LogService(requestLogFieldsSource(requestContext))` (tests); the module below wires it.
 * **Where to use:** wherever this API builds a `LogService` itself.
 * **Design:** Adapter — `RequestLogFields` keeps its exact four keys (the tenant-in-logs guard pins them), the kit
 * takes any string record; the copy is where the two meet, without a cast.
 */
export function requestLogFieldsSource(requestContext: RequestContextService): LogFieldsSource {
	return {
		logFields: (): LogFields | undefined => {
			const fields: RequestLogFields | undefined = requestContext.logFields();
			return fields === undefined ? undefined : { ...fields };
		},
	};
}

/**
 * Application-wide structured logging: `@kit/logging`'s global `LoggingModule`, bound to this API.
 *
 * - Every line written inside a request carries its correlation id, user, impersonator and tenant, read from the one
 *   request context (ADR 017) — `RequestContextService` is the kit's `LogFieldsSource`.
 * - Post-GC heap leak detection runs when `MEMORY_MONITORING` is on (always on in production), with the
 *   `MEMORY_LEAK_*` thresholds.
 *
 * Global, so any module can inject `LogService` without importing this one; imported once in the root `AppModule`.
 *
 * Design: DIP — the kit depends on the two ports, this module supplies the product's implementations.
 */
export const LogsModule: DynamicModule = LoggingModule.forRoot({
	logFieldsSource: { useFactory: requestLogFieldsSource, inject: [RequestContextService] },
	memoryMonitor: {
		useFactory: (config: TypedConfigService): MemoryMonitorOptions => ({
			enabled: config.observability.memoryMonitoring,
			leakDetection: config.observability.memoryLeakDetection,
		}),
		inject: [TypedConfigService],
	},
});
