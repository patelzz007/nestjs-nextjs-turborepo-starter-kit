// @kit/jobs — periodic maintenance jobs on BullMQ (one idempotent scheduler per job, registered together after boot,
// retried, reported as a health indicator) and signed tenant job contexts (a worker trusts the tenant a job claims only
// when its HMAC verifies).
export {
	registerMaintenanceScheduler,
	type MaintenanceSchedulerDefinition,
	type MaintenanceSchedulerLog,
	type MaintenanceSchedulerQueue,
	type QueuedJob,
} from "./maintenance-scheduler";
export { MaintenanceSchedulerModule, type MaintenanceSchedulerModuleOptions } from "./maintenance-scheduler.module";
export {
	MAINTENANCE_JOB_OPTIONS,
	MAINTENANCE_SCHEDULER_RETRY_MS,
	MAINTENANCE_SCHEDULER_TIMEOUT_MS,
	MaintenanceSchedulerRegistry,
	type MaintenanceSchedulerState,
} from "./maintenance-scheduler.registry";
export * from "./tenant-job-signature";
