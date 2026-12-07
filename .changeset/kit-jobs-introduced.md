---
"@kit/jobs": minor
"@kit/messaging": minor
---

Introduce `@kit/jobs`: periodic maintenance jobs on BullMQ and signed tenant job contexts. `registerMaintenanceScheduler` and the tenant-job signing helpers move here from `@kit/messaging` (which no longer exports them); new `MaintenanceSchedulerRegistry` (collects every module's schedulers, registers them together after boot with a timeout and retries, and reports as a `@kit/health` indicator) and `MaintenanceSchedulerModule.forRoot({ jobOptions })`.
