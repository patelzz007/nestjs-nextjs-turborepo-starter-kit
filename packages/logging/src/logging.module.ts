// ============================================
// logging.module.ts - the NestJS wiring of the log service and the memory monitor
// ============================================
// `LoggingModule.forRoot` provides the `LogService` everywhere (global) and starts the memory monitor; the product says
// where request fields come from and how the monitor is configured. The fixed providers are the module's static
// metadata; `forRoot` adds only the two that depend on the product (Nest merges both).
//
// Design: Builder (a dynamic module from options); DIP — the product's request context and config come in as a
// token and a factory; OCP — a product configures, never edits, the module.

import { Global, Module, type DynamicModule, type FactoryProvider } from "@nestjs/common";

import { LOG_FIELDS_SOURCE, type LogFieldsSource } from "./log-options";
import { LogService } from "./log.service";
import { MEMORY_MONITOR_OPTIONS, MemoryMonitorService, type MemoryMonitorOptions } from "./memory/memory-monitor.service";
import { NodePostGcHeapProbe, POST_GC_HEAP_PROBE, type PostGcHeapProbe } from "./memory/post-gc-heap-probe";

/** How {@link LoggingModule.forRoot} is configured. */
export interface LoggingModuleOptions {
	/** Builds the `LogFieldsSource` from injected services (`inject`), typically an adapter over the request context. */
	readonly logFieldsSource: Pick<FactoryProvider<LogFieldsSource>, "useFactory" | "inject">;
	/** Builds the memory monitor's options from injected services (`inject`), typically the product's config. */
	readonly memoryMonitor: Pick<FactoryProvider<MemoryMonitorOptions>, "useFactory" | "inject">;
}

/**
 * The Node post-GC heap probe.
 *
 * **Design:** Factory — the production probe; tests construct the monitor with their own.
 */
function nodePostGcHeapProbe(): PostGcHeapProbe {
	return new NodePostGcHeapProbe();
}

/**
 * The global logging module.
 *
 * **How to use:** in the root module,
 * `LoggingModule.forRoot({ logFieldsSource: { useFactory: (context: RequestContext) => ({ logFields: () =>
 * context.fields() }), inject: [RequestContext] }, memoryMonitor: { useFactory: (config: Config) =>
 * ({ enabled: config.memoryMonitoring, leakDetection: config.leakDetection }), inject: [Config] } })`.
 * **Where to use:** once, in the application's root module.
 * **Design:** Builder (static factory → `DynamicModule`); DIP — the product supplies the source and the options.
 */
@Global()
@Module({
	providers: [LogService, MemoryMonitorService, { provide: POST_GC_HEAP_PROBE, useFactory: nodePostGcHeapProbe }],
	exports: [LogService],
})
export class LoggingModule {
	/**
	 * The module with `options` bound.
	 *
	 * **How to use:** `imports: [LoggingModule.forRoot(options)]`.
	 * **Where to use:** the root module only (it is global).
	 * **Design:** Builder — only the product-dependent providers are added here.
	 */
	public static forRoot(options: LoggingModuleOptions): DynamicModule {
		return {
			module: LoggingModule,
			global: true,
			providers: [
				{ provide: LOG_FIELDS_SOURCE, ...options.logFieldsSource },
				{ provide: MEMORY_MONITOR_OPTIONS, ...options.memoryMonitor },
			],
		};
	}
}
