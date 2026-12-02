// ============================================
// infrastructure/operations.wiring.ts — the operations module's load-time choices and factories
// ============================================
// Design patterns:
//   - STRATEGY: the job queues are BullMQ when Redis is configured (always in production), in this process
//     (backups) or unavailable (load tests) otherwise. `OperationsModule` decides once, at load, from the
//     validated config; the choice lives here so both arms are tested.
//   - FACTORY: the providers that need more than a constructor call (the dependency probes, the cloud facts,
//     the instance reporter, the queue admin) are named functions here, so `OperationsModule` only wires them.

import { hostname } from "node:os";

import { getQueueToken } from "@nestjs/bullmq";
import type { Provider, Type } from "@nestjs/common";
import { ModuleRef } from "@nestjs/core";
import { ALL_QUEUE_NAMES, epochMs, OPS_HOUR_MS, QUEUE_NAMES, type LoadTestJob, type QueueName } from "@workspace/shared";
import type { Queue } from "bullmq";
import type { Pool } from "pg";
import type { Redis } from "ioredis";

import type { TypedConfigService } from "../../../config/typed-config.service";
import { systemActor } from "../../../platform/application/actor-context";
import type { Clock } from "../../../platform/application/clock.port";
import type { UnitOfWork } from "../../../platform/application/unit-of-work.port";
import { HEALTH_PROBE_PATHS } from "../../../platform/infrastructure/http/probe-routes";
import type { TenantTransactionService } from "../../../prisma/tenant-transaction.service";
import type { OperationsScope } from "../application/operations-scope";
import { BACKUP_QUEUE, type BackupQueuePort } from "../application/ports/backup.ports";
import type { CloudServerFactsPort } from "../application/ports/cloud-server-facts.port";
import type { DependencyProbe } from "../application/ports/dependency-probe.port";
import { LOAD_TEST_QUEUE, type LoadTestQueuePort } from "../application/ports/load-test.ports";
import type { OperationsReads } from "../application/ports/operations-reads.port";
import { BACKUP_RUNNER, OPS_INSTANCE_RECORD_OPERATION, OPS_MONITOR_COLLECT_OPERATION, OPS_RESTORE_DRILL_OPERATION } from "../application/ports/operations.tokens";
import type { OpsLiveStore } from "../application/ports/ops-live-store.port";
import type { QueueAdminPort } from "../application/ports/queue-admin.port";
import { RESTORE_DRILL_QUEUE, RESTORE_DRILL_SERVICE, type RestoreDrillQueuePort } from "../application/ports/restore-drill.port";
import type { BackupRunner } from "../application/services/backup-runner";
import { InstanceReporter, type InstanceDbPoolLoad } from "../application/services/instance-reporter";
import type { RestoreDrillService } from "../application/services/restore-drill.service";
import { BullBackupQueue, BullRestoreDrillQueue, InlineBackupQueue, InlineRestoreDrillQueue, type OpsBackupJob, type OpsRestoreDrillJob } from "./backup/backup-queue";
import { OperationsQueueModule } from "./backup/operations-queue.module";
import type { CloudFetch } from "./cloud/cloud-server-facts.adapter";
import { CloudServerFactsRegistry } from "./cloud/cloud-server-facts.registry";
import type { ProcessSample } from "./instance/process-metrics.sampler";
import type { RequestMetricsRecorder } from "./instance/request-metrics.recorder";
import { InMemoryOpsLiveStore, RedisOpsLiveStore, type OpsLiveRedis } from "./live/redis-ops-live.store";
import { BullLoadTestQueue, LoadTestEventsListener, UnavailableLoadTestQueue } from "./load-test/load-test-queue";
import { EndpointsProbe, KafkaProbe, PostgresProbe, QueuesProbe, RabbitMqProbe, RedisProbe, type CountableQueue, type PingableProducer } from "./probes/dependency-probes";
import { BullMqQueueAdmin, UnavailableQueueAdmin, type AdministeredQueue } from "./queues/bullmq-queue-admin.adapter";

const HOURS_PER_DAY = 24;

/** The BullMQ worker module, imported only with Redis (it registers a worker on a queue that exists only with Redis). */
export function operationsQueueImports(hasRedis: boolean): readonly Type[] {
	return hasRedis ? [OperationsQueueModule] : [];
}

export function bullBackupQueue(queue: Queue<OpsBackupJob>): BackupQueuePort {
	return new BullBackupQueue(queue);
}

export function bullRestoreDrillQueue(queue: Queue<OpsBackupJob | OpsRestoreDrillJob>): RestoreDrillQueuePort {
	return new BullRestoreDrillQueue(queue);
}

export function bullLoadTestQueue(queue: Queue<LoadTestJob>): LoadTestQueuePort {
	return new BullLoadTestQueue(queue);
}

/** The runner is resolved when a backup is queued (the runner itself needs this queue). */
export function inlineBackupQueue(moduleRef: ModuleRef): BackupQueuePort {
	return new InlineBackupQueue((backupId: string): Promise<void> => moduleRef.get<BackupRunner>(BACKUP_RUNNER).run(backupId));
}

/** The drill service is resolved when a drill is queued (it needs this queue too). */
export function inlineRestoreDrillQueue(moduleRef: ModuleRef): RestoreDrillQueuePort {
	return new InlineRestoreDrillQueue(async (): Promise<void> => {
		await moduleRef
			.get<RestoreDrillService>(RESTORE_DRILL_SERVICE)
			.run(systemActor(OPS_RESTORE_DRILL_OPERATION, "job", null, "Restore the latest backup into a throwaway database and check it", null));
	});
}

export function unavailableLoadTestQueue(): LoadTestQueuePort {
	return new UnavailableLoadTestQueue();
}

/** The job queues' adapters: BullMQ (and the load runner's events) with Redis, in-process or unavailable without. */
export function operationsQueueProviders(hasRedis: boolean): readonly Provider[] {
	if (hasRedis) {
		return [
			{ provide: BACKUP_QUEUE, inject: [getQueueToken(QUEUE_NAMES.operationsBackup)], useFactory: bullBackupQueue },
			{ provide: RESTORE_DRILL_QUEUE, inject: [getQueueToken(QUEUE_NAMES.operationsBackup)], useFactory: bullRestoreDrillQueue },
			{ provide: LOAD_TEST_QUEUE, inject: [getQueueToken(QUEUE_NAMES.operationsLoadTest)], useFactory: bullLoadTestQueue },
			LoadTestEventsListener,
		];
	}
	return [
		{ provide: BACKUP_QUEUE, inject: [ModuleRef], useFactory: inlineBackupQueue },
		{ provide: RESTORE_DRILL_QUEUE, inject: [ModuleRef], useFactory: inlineRestoreDrillQueue },
		{ provide: LOAD_TEST_QUEUE, useFactory: unavailableLoadTestQueue },
	];
}

/** Every registered BullMQ queue (they exist only with Redis). */
function registeredQueues(moduleRef: ModuleRef): CountableQueue[] {
	return ALL_QUEUE_NAMES.map((name: QueueName): CountableQueue => moduleRef.get<Queue>(getQueueToken(name), { strict: false }));
}

/** The probe of every dependency the instances need (Strategy: one class each). */
export function dependencyProbes(
	config: TypedConfigService,
	reads: OperationsReads,
	transactions: Pick<TenantTransactionService, "withSystemOperation">,
	redis: Pick<Redis, "info"> | null,
	kafka: PingableProducer,
	moduleRef: ModuleRef,
	clock: Clock,
): DependencyProbe[] {
	const actor = systemActor(OPS_MONITOR_COLLECT_OPERATION, "job", null, "Check the database's statistics", null);
	return [
		new PostgresProbe(
			(work) => transactions.withSystemOperation({ operation: OPS_MONITOR_COLLECT_OPERATION, reason: "Read the database's statistics", actorUserId: null }, work),
			async (): Promise<number | null> => {
				const dayAgo = epochMs(Math.max(0, clock.now() - HOURS_PER_DAY * OPS_HOUR_MS));
				const points = await reads.read(actor, (scope) => scope.history.dependencyPoints("POSTGRES", "MINUTE", dayAgo, epochMs(dayAgo + OPS_HOUR_MS)));
				return points.at(0)?.sizeBytes ?? null;
			},
		),
		new RedisProbe(redis),
		new QueuesProbe(config.messaging.redisUrl === undefined ? null : registeredQueues(moduleRef)),
		new KafkaProbe(kafka, config.messaging.kafkaBrokers?.length ?? 0),
		new RabbitMqProbe(config.messaging.rabbitmqUrl),
		new EndpointsProbe([`${config.http.publicUrl}/${HEALTH_PROBE_PATHS.liveness}`, config.clientApps.webUrl, config.clientApps.adminUrl, config.clientApps.merchantUrl]),
	];
}

/** The cloud providers' server facts, one adapter per configured token. */
export function cloudServerFacts(config: TypedConfigService, fetchImpl: CloudFetch = fetch): CloudServerFactsPort {
	return CloudServerFactsRegistry.fromTokens(config.operations.cloudTokens, fetchImpl);
}

/** The queues' admin: BullMQ's own queues with Redis, unavailable without. */
export function queueAdmin(config: TypedConfigService, moduleRef: ModuleRef): QueueAdminPort {
	return config.messaging.redisUrl === undefined
		? new UnavailableQueueAdmin()
		: new BullMqQueueAdmin(ALL_QUEUE_NAMES, (name: QueueName): AdministeredQueue => moduleRef.get<Queue>(getQueueToken(name), { strict: false }));
}

/** The live numbers: in Redis when the API has it (shared by every instance), in this process's memory otherwise. */
export function opsLiveStore(redis: OpsLiveRedis | null, config: Pick<TypedConfigService, "redisNamespace">): OpsLiveStore {
	return redis === null ? new InMemoryOpsLiveStore() : new RedisOpsLiveStore(redis, config.redisNamespace);
}

/** The database pool's counters the reporter reads. */
export interface ReportedPool {
	connectionPool(): Pick<Pool, "totalCount" | "idleCount" | "waitingCount">;
}

/** This process's sampler, started with the reporter (`ProcessMetricsSampler`). */
export interface StartableSampler {
	start(): void;
	sample(): ProcessSample;
}

/** This process reporting itself as an `api` instance: its samples, its finished minutes and its database pool. */
export function apiInstanceReporter(
	clock: Clock,
	live: OpsLiveStore,
	uow: UnitOfWork<OperationsScope>,
	requests: Pick<RequestMetricsRecorder, "takeMinute">,
	prisma: ReportedPool,
	sampler: StartableSampler,
): InstanceReporter {
	sampler.start();
	return new InstanceReporter({
		service: "api",
		hostname: hostname(),
		pid: process.pid,
		clock,
		live,
		uow,
		actor: systemActor(OPS_INSTANCE_RECORD_OPERATION, "job", null, "Record this instance's finished minute", null),
		sample: (): ProcessSample => sampler.sample(),
		takeMinuteRequests: () => requests.takeMinute(),
		dbPool: (): InstanceDbPoolLoad => {
			const pool = prisma.connectionPool();
			return { inUse: pool.totalCount - pool.idleCount, waiting: pool.waitingCount };
		},
	});
}
