// @kit/health — liveness, readiness and diagnostics probes for a NestJS service. The response contracts are also
// available on their own (zod only) from `@kit/health/contracts`.
export * from "./contracts/index";
export { HealthProbesModule, type HealthProbesModuleOptions } from "./health-probes.module";
export { HEALTH_DATABASE_PROBE, HealthService, MODULE_HEALTH_INDICATORS } from "./health.service";
export {
	toModuleHealthDetails,
	type ModuleHealthIndicator,
	type ModuleHealthReport,
	type ModuleHealthReportValue,
	type RegisteredModuleHealthIndicator,
} from "./module-health";
export { HEALTH_PROBE_TIMEOUT_MS, probeWithTimeout } from "./probe-with-timeout";
