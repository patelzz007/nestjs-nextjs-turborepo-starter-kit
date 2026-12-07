// ============================================
// @kit/logging — structured logging for NestJS services
// ============================================
// The structured `LogService` (request fields through a port, metadata redaction), the operational-alert logger, and
// post-GC heap leak detection. Node and NestJS only.
//
// Design: Facade — one entry; each part is usable alone (a service may take the leak monitor without the log service).

export {
	LOG_FIELDS_SOURCE,
	LogMetadataSchema,
	LogOptionsSchema,
	type LogFields,
	type LogFieldsSource,
	type LogMetadata,
	type LogOptions,
	type LogOptionsWithTrace,
} from "./log-options";
export { LogService } from "./log.service";
export { LoggerOperationalAlerts } from "./logger-operational-alerts";
export { LoggingModule, type LoggingModuleOptions } from "./logging.module";
export { OperationalAlertsLogModule } from "./operational-alerts-log.module";
export {
	BYTES_PER_MB,
	HEAP_FLOOR_BUCKETS_PER_WINDOW,
	HeapGrowthDetector,
	MIN_HEAP_FLOOR_BUCKETS,
	MIN_WINDOW_COVERAGE_RATIO,
	type HeapGrowthAssessment,
	type HeapGrowthDetectionOptions,
	type HeapSample,
} from "./memory/heap-growth-detector";
export { MEMORY_MONITOR_OPTIONS, MemoryMonitorService, type MemoryMonitorOptions } from "./memory/memory-monitor.service";
export { NodePostGcHeapProbe, POST_GC_HEAP_PROBE, type PostGcHeapProbe } from "./memory/post-gc-heap-probe";
