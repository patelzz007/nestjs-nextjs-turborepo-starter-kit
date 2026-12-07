# `@kit/jobs`

Background jobs a NestJS service runs on BullMQ, beyond the queues themselves:

- **Periodic maintenance jobs.** `registerMaintenanceScheduler` upserts one scheduler per job (keyed by a fixed id, so
  every instance may call it and there is still one cluster-wide), first removing leftovers of BullMQ's legacy
  repeatable API. `MaintenanceSchedulerRegistry` collects every module's schedulers while they initialise and registers
  them together once the service has booted — boot never waits on Redis — bounded by a timeout, retried on failure,
  and reported as a `@kit/health` indicator (critical until the first attempt settles).
- **Signed tenant job contexts.** `signTenantJobContext` / `verifyTenantJobContext`: a worker trusts the tenant a job
  claims only when its HMAC-SHA256 verifies and it has not expired. There is no default secret: without one, signing
  throws and verifying rejects everything (fail closed).

| | |
|---|---|
| **Runtime** | Node, inside a NestJS application (the signing helpers have no NestJS dependency) |
| **Licence** | MIT. `"private": true` until the first publish (decision P4) |
| **Dependencies** | `@kit/core`, `@kit/health`; peers `@nestjs/common`, `bullmq`, `zod` |
| **Forbidden consumers** | Browser bundles and mobile apps |

## Public exports

| Entry | What it gives |
|---|---|
| `@kit/jobs` | `registerMaintenanceScheduler`, `MaintenanceSchedulerDefinition`, `MaintenanceSchedulerQueue`, `MaintenanceSchedulerLog`, `QueuedJob`; `MaintenanceSchedulerRegistry`, `MaintenanceSchedulerState`, `MAINTENANCE_JOB_OPTIONS`, `MAINTENANCE_SCHEDULER_TIMEOUT_MS`, `MAINTENANCE_SCHEDULER_RETRY_MS`; `MaintenanceSchedulerModule.forRoot({ jobOptions })`; `signTenantJobContext`, `verifyTenantJobContext`, `TenantJobContext`, `TenantJobSigningKey`, `TenantJobSigningNotConfiguredError`, `UnverifiedTenantJobError` |

## Options

| Option | What it is |
|---|---|
| `MaintenanceSchedulerModule.forRoot({ jobOptions })` | BullMQ options of every maintenance tick; `removeOnComplete` / `removeOnFail` must bound how many finished runs Redis keeps |
| `TenantJobSigningKey` | `{ secret: string \| null, secretName }` — the secret, or `null` when unset (fail closed), and the setting's name for the error |

```ts
@Module({ imports: [MaintenanceSchedulerModule.forRoot({ jobOptions: { attempts: 3, removeOnComplete: 50, removeOnFail: 200 } })] })
export class AppModule {}

// in a queue module
public onModuleInit(): void {
	this.registry.add(this.queue, { queueName: "outbox.publish", schedulerId: "outbox-publish", everyMs: 5_000, jobName: "drain", data: {} });
}
```

## Required models

None.

## Tests

Unit tests in `__tests__/`, 100% on all four coverage metrics (R11), with a fake queue — no Redis.
