import "reflect-metadata";

import { createHash } from "node:crypto";
import { Readable } from "node:stream";

import { getQueueToken } from "@nestjs/bullmq";
import { Logger, type Provider } from "@nestjs/common";
import { ModuleRef } from "@nestjs/core";
import { SchedulerRegistry } from "@nestjs/schedule";
import { Test, type TestingModule } from "@nestjs/testing";
import {
	ALL_QUEUE_NAMES,
	epochMs,
	OPS_HOUR_MS,
	OPS_MINUTE_MS,
	OPS_SAMPLE_INTERVAL_MS,
	OPS_SLOWEST_ENDPOINT_COUNT,
	QUEUE_JOB_OPTIONS,
	QUEUE_NAMES,
	type LoadTestJob,
	type LoadTestOutcome,
	type OpsDependencyStatus,
	type QueueName,
} from "@workspace/shared";
import * as bcrypt from "bcrypt";
import type { JobType } from "bullmq";
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { z } from "zod";

import { CollaboratorRecorder } from "../../../../../e2e/support/controller-harness";
import { InMemoryObjectStorage } from "../../../../../e2e/support/file-lifecycle-fakes";
import { RecordingPrisma } from "../../../../../e2e/support/recording-prisma";
import { createTestTypedConfig } from "../../../../../e2e/support/test-api-env";
import { StreamChunkSchema, streamChunkToBuffer } from "../../../../platform/infrastructure/storage/utils/object-stream.util";
import { RedisNamespace } from "../../../../platform/infrastructure/redis/redis-namespace";
import { dependencyPoint, instanceLive, loadTestPoint, OperationsStore, serverLiveSample } from "../../application/__tests__/fakes/operations-store.fakes";
import { FakeClock, FakeLiveStore } from "../../application/__tests__/fakes/operations.fakes";
import { BACKUP_QUEUE, type BackupQueuePort } from "../../application/ports/backup.ports";
import { LOAD_TEST_QUEUE, type LoadTestQueuePort } from "../../application/ports/load-test.ports";
import { BACKUP_RUNNER } from "../../application/ports/operations.tokens";
import { RESTORE_DRILL_QUEUE, RESTORE_DRILL_SERVICE, type RestoreDrillQueuePort } from "../../application/ports/restore-drill.port";
import { OPS_BACKUP_JOB_NAME, OPS_RESTORE_DRILL_JOB_NAME } from "../backup/backup-queue";
import { OpsBackupProcessor } from "../backup/backup.processor";
import { ObjectStorageBackupAdapter } from "../backup/object-storage-backup.adapter";
import { OperationsQueueModule } from "../backup/operations-queue.module";
import { CloudServerFactsRegistry } from "../cloud/cloud-server-facts.registry";
import { ProcessMetricsSampler, type ProcessSample } from "../instance/process-metrics.sampler";
import { RequestMetricsRecorder } from "../instance/request-metrics.recorder";
import { InMemoryOpsLiveStore, RedisOpsLiveStore, type OpsLiveRedis } from "../live/redis-ops-live.store";
import { LOAD_TEST_JOB_NAME, LoadTestEventsListener, RandomLoadTestPasswords } from "../load-test/load-test-queue";
import { OperationsScheduler } from "../operations.scheduler";
import { apiInstanceReporter, cloudServerFacts, dependencyProbes, operationsQueueImports, operationsQueueProviders, opsLiveStore, queueAdmin } from "../operations.wiring";
import { BullMqQueueAdmin, UnavailableQueueAdmin, type AdministeredJob, type AdministeredQueue } from "../queues/bullmq-queue-admin.adapter";

const NOW = Date.UTC(2026, 11, 1, 12, 0, 30);
const MINUTE_MS = 60_000;
const BACKUP_ID = "0b5c3f8e-6a8f-4e0e-9f4e-2f6c1d9a7b11";
const RUN_ID = "4f1f8c1e-2b7a-4c3e-8d6f-5a9b0c1d2e3f";
const REDIS_ENV = { REDIS_URL: "redis://127.0.0.1:6379" };
/** bcrypt's smallest cost: enough to check the hash, quick in a test. */
const BCRYPT_TEST_ROUNDS = 4;

const LOAD_TEST_JOB: LoadTestJob = {
	runId: RUN_ID,
	baseUrl: "http://127.0.0.1:8080",
	target: "SCENARIO",
	scenario: "sign-in",
	endpoint: null,
	mixWeights: null,
	shape: "CONSTANT",
	virtualUsers: 5,
	requestsPerSecond: 10,
	durationSeconds: 30,
	tenantSlug: "load-test",
	customers: [],
	staff: [],
	abortKey: "ops:stop:run",
	origins: { web: "http://127.0.0.1:3000", merchant: "http://127.0.0.1:3002" },
	apiPrefix: "/api/v1",
	trafficKey: "traffic-key",
};

const OUTCOME: LoadTestOutcome = {
	status: "COMPLETED",
	abortReason: null,
	error: null,
	points: [],
	steps: [],
	totals: { requests: 0, failures: 0, p50Ms: null, p95Ms: null, p99Ms: null, peakRps: null },
};

/** Resolves once the work `setImmediate` scheduled (and what it awaits) has run. */
async function settle(): Promise<void> {
	const turn = (): Promise<void> =>
		new Promise<void>((resolve): void => {
			setImmediate(resolve);
		});
	await turn();
	await turn();
	await turn();
}

async function text(stream: Readable): Promise<string> {
	const chunks: Buffer[] = [];
	for await (const chunk of stream) {
		chunks.push(streamChunkToBuffer(StreamChunkSchema.parse(chunk)));
	}
	return Buffer.concat(chunks).toString();
}

/** A failed (or not) BullMQ job, as the queue admin reads it. */
function failedJob(overrides: Partial<AdministeredJob> = {}, failed = true): AdministeredJob & { readonly actions: string[] } {
	const actions: string[] = [];
	return {
		id: "job-1",
		name: "send",
		failedReason: "SMTP refused",
		attemptsMade: 3,
		opts: { attempts: 5 },
		timestamp: NOW - MINUTE_MS,
		finishedOn: NOW,
		retry: (): Promise<void> => {
			actions.push("retry");
			return Promise.resolve();
		},
		remove: (): Promise<void> => {
			actions.push("remove");
			return Promise.resolve();
		},
		isFailed: (): Promise<boolean> => Promise.resolve(failed),
		...overrides,
		actions,
	};
}

/** A failed job BullMQ left without an id, a reason, an attempts option or a finish time. */
function unnamedJob(): AdministeredJob {
	const { id: omittedId, finishedOn: omittedFinish, ...rest } = failedJob({ failedReason: "", opts: {} });
	expect([omittedId, omittedFinish]).toStrictEqual(["job-1", NOW]);
	return rest;
}

/** A BullMQ queue as the probes and the queue admin read it. */
class FakeQueue implements AdministeredQueue {
	public readonly asked: string[] = [];

	public constructor(
		public readonly name: string,
		private readonly counts: Record<string, number> = {},
		private readonly jobs: readonly AdministeredJob[] = [],
	) {}

	public getJobCounts(...types: JobType[]): Promise<Record<string, number>> {
		this.asked.push(types.join(","));
		return Promise.resolve(this.counts);
	}

	public isPaused(): Promise<boolean> {
		return Promise.resolve(this.name === QUEUE_NAMES.operationsBackup);
	}

	public getMetrics(type: "completed" | "failed"): Promise<{ meta: { count: number; prevTS: number; prevCount: number }; data: number[] }> {
		return Promise.resolve({ meta: { count: type === "completed" ? 4 : 1, prevTS: 0, prevCount: 0 }, data: [] });
	}

	public getFailed(start = 0, end = 0): Promise<AdministeredJob[]> {
		this.asked.push(`failed ${String(start)}-${String(end)}`);
		return Promise.resolve([...this.jobs]);
	}

	public getFailedCount(): Promise<number> {
		return Promise.resolve(this.jobs.length);
	}

	public getJob(jobId: string): Promise<AdministeredJob | undefined> {
		return Promise.resolve(this.jobs.find((job: AdministeredJob): boolean => job.id === jobId));
	}
}

/** Every registered queue under its Nest token. */
function queueProviders(queues: ReadonlyMap<string, FakeQueue>): Provider[] {
	return ALL_QUEUE_NAMES.map((name: QueueName): Provider => ({ provide: getQueueToken(name), useValue: queues.get(name) ?? new FakeQueue(name) }));
}

async function moduleRefOver(providers: readonly Provider[]): Promise<{ readonly moduleRef: ModuleRef; readonly close: () => Promise<void> }> {
	const testing: TestingModule = await Test.createTestingModule({ providers: [...providers] }).compile();
	return { moduleRef: testing.get(ModuleRef), close: (): Promise<void> => testing.close() };
}

let errors: MockInstance<Logger["error"]>;

beforeEach(() => {
	errors = vi.spyOn(Logger.prototype, "error").mockImplementation((): void => {});
});

afterEach(() => {
	errors.mockRestore();
});

describe("operations queue wiring without Redis", () => {
	it("mounts no BullMQ worker module", () => {
		expect(operationsQueueImports(false)).toStrictEqual([]);
		expect(operationsQueueImports(true)).toStrictEqual([OperationsQueueModule]);
	});

	it("runs a queued backup in this process once the request has answered, resolving the runner then; a failure is logged", async () => {
		const ran: string[] = [];
		let fail = false;
		const runner = {
			run: (backupId: string): Promise<void> => {
				ran.push(backupId);
				return fail ? Promise.reject(new Error("disk full")) : Promise.resolve();
			},
		};
		const testing = await Test.createTestingModule({ providers: [...operationsQueueProviders(false), { provide: BACKUP_RUNNER, useValue: runner }] }).compile();
		const queue = testing.get<BackupQueuePort>(BACKUP_QUEUE);

		await queue.enqueue(BACKUP_ID);
		expect(ran).toStrictEqual([]);
		await settle();
		expect(ran).toStrictEqual([BACKUP_ID]);

		fail = true;
		await queue.enqueue(BACKUP_ID);
		await settle();
		expect(errors.mock.calls).toMatchObject([[{ event: "operations.backup.inline_failed", backupId: BACKUP_ID, error: "disk full" }]]);
		await testing.close();
	});

	it("runs a restore drill once per week's slot as the restore-drill job, logging a failure", async () => {
		const actors: string[] = [];
		let fail = false;
		const drills = {
			run: (actor: { readonly reason: string }): Promise<void> => {
				actors.push(actor.reason);
				return fail ? Promise.reject(new Error("no backup to restore")) : Promise.resolve();
			},
		};
		const testing = await Test.createTestingModule({ providers: [...operationsQueueProviders(false), { provide: RESTORE_DRILL_SERVICE, useValue: drills }] }).compile();
		const queue = testing.get<RestoreDrillQueuePort>(RESTORE_DRILL_QUEUE);

		await queue.enqueue("2026-W49");
		await queue.enqueue("2026-W49");
		await settle();
		expect(actors).toStrictEqual(["Restore the latest backup into a throwaway database and check it"]);

		fail = true;
		await queue.enqueue("2026-W50");
		await settle();
		expect(errors.mock.calls).toMatchObject([[{ event: "operations.restore_drill.inline_failed", slot: "2026-W50", error: "no backup to restore" }]]);
		await testing.close();
	});

	it("has no load runner to hand a load test to", async () => {
		const testing = await Test.createTestingModule({ providers: [...operationsQueueProviders(false)] }).compile();
		const queue = testing.get<LoadTestQueuePort>(LOAD_TEST_QUEUE);

		expect(queue.available).toBe(false);
		await expect(queue.enqueue(LOAD_TEST_JOB)).rejects.toThrow("Load tests need Redis (REDIS_URL) for the load runner's queue");
		await expect(queue.removeWaiting(RUN_ID)).resolves.toBe(false);
		await testing.close();
	});
});

describe("operations queue wiring with Redis", () => {
	async function mounted(): Promise<{ readonly testing: TestingModule; readonly recorder: CollaboratorRecorder }> {
		const recorder = new CollaboratorRecorder();
		const testing = await Test.createTestingModule({ providers: [...operationsQueueProviders(true)] })
			.useMocker((): object => recorder.collaborator())
			.compile();
		return { testing, recorder };
	}

	it("adds one job per backup, per drill week and per load-test run, each keyed so a retry never queues it twice", async () => {
		const { testing, recorder } = await mounted();

		await testing.get<BackupQueuePort>(BACKUP_QUEUE).enqueue(BACKUP_ID);
		await testing.get<RestoreDrillQueuePort>(RESTORE_DRILL_QUEUE).enqueue("2026-W49");
		const loadTests = testing.get<LoadTestQueuePort>(LOAD_TEST_QUEUE);
		await loadTests.enqueue(LOAD_TEST_JOB);

		expect(loadTests.available).toBe(true);
		expect(recorder.callsTo("add")).toStrictEqual([
			[OPS_BACKUP_JOB_NAME, { backupId: BACKUP_ID }, { ...QUEUE_JOB_OPTIONS.operationsBackup, jobId: BACKUP_ID }],
			[OPS_RESTORE_DRILL_JOB_NAME, { slot: "2026-W49" }, { ...QUEUE_JOB_OPTIONS.operationsBackup, jobId: "restore-drill-2026-W49" }],
			[LOAD_TEST_JOB_NAME, LOAD_TEST_JOB, { ...QUEUE_JOB_OPTIONS.operationsLoadTest, jobId: RUN_ID }],
		]);
		await testing.close();
	});

	it("removes a load test's job only while it still waits for the runner", async () => {
		const { testing, recorder } = await mounted();
		const queue = testing.get<LoadTestQueuePort>(LOAD_TEST_QUEUE);

		recorder.answer("getJob", undefined);
		await expect(queue.removeWaiting(RUN_ID)).resolves.toBe(false);

		recorder.answer("getJob", recorder.collaborator()).answer("isWaiting", false);
		await expect(queue.removeWaiting(RUN_ID)).resolves.toBe(false);

		recorder.answer("isWaiting", true);
		await expect(queue.removeWaiting(RUN_ID)).resolves.toBe(true);
		expect(recorder.callsTo("remove")).toStrictEqual([[]]);
		await testing.close();
	});

	it("records the load runner's events: start, each readable second, the outcome (or an unreadable one) and a failure", async () => {
		const { testing, recorder } = await mounted();
		const listener = testing.get(LoadTestEventsListener);
		const progress = { points: [loadTestPoint(1)], steps: [] };

		await listener.onActive({ jobId: RUN_ID });
		await listener.onProgress({ jobId: RUN_ID, data: progress });
		await listener.onProgress({ jobId: RUN_ID, data: 42 });
		await listener.onCompleted({ jobId: RUN_ID, returnvalue: "not an outcome" });
		await listener.onFailed({ jobId: RUN_ID, failedReason: "runner crashed" });

		expect(recorder.calls.map((call): string => call.method)).toStrictEqual(["started", "progress", "failed", "failed"]);
		expect(recorder.callsTo("started")).toStrictEqual([[RUN_ID]]);
		expect(recorder.callsTo("progress")).toStrictEqual([[RUN_ID, progress]]);
		expect(recorder.callsTo("failed")).toStrictEqual([
			[RUN_ID, "The load runner returned an outcome this API does not understand"],
			[RUN_ID, "runner crashed"],
		]);
		await testing.close();
	});

	it("records a completed run's outcome when BullMQ hands it back as the job's return value", async () => {
		const { testing, recorder } = await mounted();

		await testing.get(LoadTestEventsListener).onCompleted({ jobId: RUN_ID, returnvalue: OUTCOME });

		expect(recorder.callsTo("finished")).toStrictEqual([[RUN_ID, OUTCOME]]);
		await testing.close();
	});

	it("logs an event it could not record (the next one records the run again)", async () => {
		const { testing, recorder } = await mounted();
		recorder.rejectWith("started", new Error("database unavailable"));

		await testing.get(LoadTestEventsListener).onActive({ jobId: RUN_ID });

		expect(errors.mock.calls).toMatchObject([[{ event: "load_test.record_failed", runId: RUN_ID, error: "database unavailable" }]]);
		await testing.close();
	});
});

describe("OpsBackupProcessor", () => {
	it("runs the backup a job names, or the restore drill for a drill job", async () => {
		const backups: string[] = [];
		const drills: string[] = [];
		const testing = await Test.createTestingModule({
			providers: [
				OpsBackupProcessor,
				{ provide: BACKUP_RUNNER, useValue: { run: (backupId: string): Promise<void> => Promise.resolve(void backups.push(backupId)) } },
				{ provide: RESTORE_DRILL_SERVICE, useValue: { run: (actor: { readonly reason: string }): Promise<void> => Promise.resolve(void drills.push(actor.reason)) } },
			],
		}).compile();
		const processor = testing.get(OpsBackupProcessor);

		await processor.process({ name: OPS_BACKUP_JOB_NAME, data: { backupId: BACKUP_ID } });
		await processor.process({ name: OPS_RESTORE_DRILL_JOB_NAME, data: { slot: "2026-W49" } });
		await expect(processor.process({ name: OPS_BACKUP_JOB_NAME, data: { backupId: "not-a-uuid" } })).rejects.toThrow();

		expect(backups).toStrictEqual([BACKUP_ID]);
		expect(drills).toStrictEqual(["Restore the latest backup into a throwaway database and check it"]);
		await testing.close();
	});
});

describe("ObjectStorageBackupAdapter", () => {
	it("streams a backup into the private container under its month, hashing it on the way through", async () => {
		const storage = new InMemoryObjectStorage();
		const backups = new ObjectStorageBackupAdapter(storage, "local", "private");

		const stored = await backups.store(BACKUP_ID, NOW, Readable.from([Buffer.from("pg_dump "), Buffer.from("output")]));

		expect(stored).toStrictEqual({
			container: "private",
			path: `backups/2026/12/${BACKUP_ID}.dump`,
			sizeBytes: "pg_dump output".length,
			checksum: createHash("sha256").update("pg_dump output").digest("hex"),
		});
		const opened = await backups.open(stored.container, stored.path);
		expect(opened === null ? null : await text(opened)).toBe("pg_dump output");

		await backups.remove(stored.container, stored.path);
		await expect(backups.open(stored.container, stored.path)).resolves.toBeNull();
	});

	it("fails the upload when the dump stream breaks", async () => {
		const backups = new ObjectStorageBackupAdapter(new InMemoryObjectStorage(), "local", "private");
		const broken = new Readable({
			read(): void {
				this.destroy(new Error("pg_dump died"));
			},
		});

		await expect(backups.store(BACKUP_ID, NOW, broken)).rejects.toThrow("pg_dump died");
	});
});

describe("RandomLoadTestPasswords", () => {
	it("issues a fresh strong password per run with its bcrypt hash", async () => {
		const passwords = new RandomLoadTestPasswords(BCRYPT_TEST_ROUNDS);

		const first = await passwords.issue();
		const second = await passwords.issue();

		expect(first.password).toMatch(/^Lt1!/);
		expect(first.password).not.toBe(second.password);
		await expect(bcrypt.compare(first.password, first.hash)).resolves.toBe(true);
	});
});

describe("RequestMetricsRecorder", () => {
	it("counts a minute's requests and errors, its percentiles and its slowest endpoints, then starts a fresh minute", () => {
		const recorder = new RequestMetricsRecorder();
		recorder.record("GET /rewards", 200, 10);
		recorder.record("GET /rewards", 404, 30);
		recorder.record("POST /claims", 500, 90);
		recorder.record("POST /claims", 302, 70);

		const minute = recorder.takeMinute();

		expect(minute).toStrictEqual({
			count: 4,
			serverErrors: 1,
			clientErrors: 1,
			p50Ms: 30,
			p95Ms: 90,
			p99Ms: 90,
			slowestEndpoints: [
				{ endpoint: "POST /claims", p95Ms: 90, count: 2 },
				{ endpoint: "GET /rewards", p95Ms: 30, count: 2 },
			],
		});
		expect(recorder.takeMinute()).toStrictEqual({ count: 0, serverErrors: 0, clientErrors: 0, p50Ms: null, p95Ms: null, p99Ms: null, slowestEndpoints: [] });
	});

	it("tracks a bounded number of endpoints per minute, and reports the slowest few", () => {
		const recorder = new RequestMetricsRecorder();
		const maxEndpoints = 500;
		for (const index of Array.from({ length: maxEndpoints + 1 }, (_value, position: number): number => position)) {
			recorder.record(`GET /scan/${String(index)}`, 404, index);
		}

		const minute = recorder.takeMinute();

		expect(minute.count).toBe(maxEndpoints + 1);
		expect(minute.slowestEndpoints).toHaveLength(OPS_SLOWEST_ENDPOINT_COUNT);
		expect(minute.slowestEndpoints.map((endpoint): string => endpoint.endpoint)).not.toContain(`GET /scan/${String(maxEndpoints)}`);
	});
});

describe("ProcessMetricsSampler", () => {
	const GcSchema = z.custom<() => void>((value) => value instanceof Function);

	it("samples this process's CPU, memory, event loop, garbage collection and handles since the previous sample", async () => {
		let now = NOW;
		const sampler = new ProcessMetricsSampler((): number => now);
		sampler.start();
		GcSchema.parse(Reflect.get(globalThis, "gc"))();
		await settle();
		now += MINUTE_MS;

		const sample: ProcessSample = sampler.sample();
		sampler.stop();

		expect(sample.cpuPercent).toBeGreaterThanOrEqual(0);
		expect(sample.rssBytes).toBeGreaterThan(0);
		expect(sample.heapUsedBytes).toBeGreaterThan(0);
		expect(sample.heapTotalBytes).toBeGreaterThanOrEqual(sample.heapUsedBytes);
		expect(sample.eventLoopLagP99Ms).toBeGreaterThanOrEqual(0);
		expect(sample.gcPauseMs).toBeGreaterThanOrEqual(0);
		expect(sample.activeHandles).toBeGreaterThanOrEqual(0);
	});
});

/** Redis as the live store uses it: strings with expiry, one hash, `SET NX` and `GETDEL`, in a map. */
class MapRedis implements OpsLiveRedis {
	public readonly strings = new Map<string, string>();
	public readonly hashes = new Map<string, Map<string, string>>();
	public readonly expiries = new Map<string, number>();

	public set(key: string, value: string, expiry: "PX", milliseconds: number): Promise<"OK">;
	public set(key: string, value: string, expiry: "PX", milliseconds: number, condition: "NX"): Promise<"OK" | null>;
	public set(key: string, value: string, _expiry: "PX", milliseconds: number, condition?: "NX"): Promise<"OK" | null> {
		if (condition === "NX" && this.strings.has(key)) {
			return Promise.resolve(null);
		}
		this.strings.set(key, value);
		this.expiries.set(key, milliseconds);
		return Promise.resolve("OK");
	}

	public mget(...keys: string[]): Promise<(string | null)[]> {
		return Promise.resolve(keys.map((key: string): string | null => this.strings.get(key) ?? null));
	}

	public hset(key: string, field: string, value: string): Promise<number> {
		const hash = this.hashes.get(key) ?? new Map<string, string>();
		hash.set(field, value);
		this.hashes.set(key, hash);
		return Promise.resolve(1);
	}

	public hdel(key: string, ...fields: string[]): Promise<number> {
		const hash = this.hashes.get(key);
		return Promise.resolve(fields.filter((field: string): boolean => hash?.delete(field) === true).length);
	}

	public hgetall(key: string): Promise<Record<string, string>> {
		return Promise.resolve(Object.fromEntries(this.hashes.get(key) ?? []));
	}

	public get(key: string): Promise<string | null> {
		return Promise.resolve(this.strings.get(key) ?? null);
	}

	public getdel(key: string): Promise<string | null> {
		const value = this.strings.get(key) ?? null;
		this.strings.delete(key);
		return Promise.resolve(value);
	}
}

describe("RedisOpsLiveStore", () => {
	const namespace = new RedisNamespace("api");

	it("keeps each server's latest sample with an expiry, skipping a missing or unreadable one", async () => {
		const redis = new MapRedis();
		const store = new RedisOpsLiveStore(redis, namespace);
		const live = serverLiveSample();

		await store.putServerLive("server-1", live);
		redis.strings.set("api:ops:server-live:server-2", "{not json");
		redis.strings.set("api:ops:server-live:server-3", JSON.stringify({ cpuPercent: "high" }));

		await expect(store.serverLive([])).resolves.toStrictEqual(new Map());
		await expect(store.serverLive(["server-1", "server-2", "server-3", "server-4"])).resolves.toStrictEqual(new Map([["server-1", live]]));
		expect(redis.expiries.has("api:ops:server-live:server-1")).toBe(true);
	});

	it("lists, removes and prunes instances, dropping unreadable entries as stale", async () => {
		const redis = new MapRedis();
		const store = new RedisOpsLiveStore(redis, namespace);
		const fresh = instanceLive({ instanceId: "api-1", sampledAt: epochMs(NOW) });
		const old = instanceLive({ instanceId: "api-2", sampledAt: epochMs(NOW - MINUTE_MS) });

		await store.putInstance(fresh);
		await store.putInstance(old);
		await redis.hset("api:ops:instances", "api-3", "garbage");
		await expect(store.instances()).resolves.toStrictEqual([fresh, old]);

		await expect(store.pruneInstances(NOW - 1)).resolves.toBe(2);
		await expect(store.pruneInstances(NOW - 1)).resolves.toBe(0);
		await store.removeInstance("api-1");
		await expect(store.instances()).resolves.toStrictEqual([]);
	});

	it("keeps the dependency list (none when absent or unreadable), claims each minute once, and keeps stop flags and one-use tickets", async () => {
		const redis = new MapRedis();
		const store = new RedisOpsLiveStore(redis, namespace);
		const statuses: OpsDependencyStatus[] = [{ dependency: "REDIS", health: "UP", configured: true, latencyMs: 1, checkedAt: epochMs(NOW), error: null, stats: null }];

		await expect(store.dependencies()).resolves.toStrictEqual([]);
		await store.putDependencies(statuses);
		await expect(store.dependencies()).resolves.toStrictEqual(statuses);

		await expect(store.claimMinute("collect", NOW)).resolves.toBe(true);
		await expect(store.claimMinute("collect", NOW)).resolves.toBe(false);

		await store.requestStop("run-1");
		expect(store.stopFlagKey("run-1")).toBe("api:ops:stop:run-1");
		expect(redis.strings.get("api:ops:stop:run-1")).toBe("1");

		await store.putTicket("ticket-1", "backup-1", MINUTE_MS);
		await expect(store.takeTicket("ticket-1")).resolves.toBe("backup-1");
		await expect(store.takeTicket("ticket-1")).resolves.toBeNull();
	});
});

describe("dependencyProbes", () => {
	const ROW = { connectionsUsed: 1, connectionsMax: 100, cacheHitPercent: 99, sizeBytes: 5_000, longestQuerySeconds: null, slowQueries: 0, deadlocks: 0 };
	const kafka = { isEnabled: (): boolean => false, ping: (): Promise<{ readonly reachable: true }> => Promise.resolve({ reachable: true }) };

	it("probes every dependency, PostgreSQL's growth measured against the size the history kept a day ago", async () => {
		const store = new OperationsStore();
		store.history.dependencyPointList = [dependencyPoint(NOW - MINUTE_MS, { sizeBytes: 3_000 })];
		const prisma = new RecordingPrisma().answer("$queryRaw", [ROW], []);
		const { moduleRef, close } = await moduleRefOver([]);

		const probes = dependencyProbes(createTestTypedConfig(), store, prisma.transactions(), null, kafka, moduleRef, new FakeClock(NOW));

		expect(probes.map((probe): string => probe.dependency)).toStrictEqual(["POSTGRES", "REDIS", "QUEUES", "KAFKA", "RABBITMQ", "ENDPOINTS"]);
		const [postgres, , queues] = probes;
		await expect(postgres?.probe()).resolves.toMatchObject({ up: true, stats: { sizeBytes: 5_000, growthBytesPerDay: 2_000 } });
		await expect(queues?.probe()).resolves.toStrictEqual({ configured: false });

		store.history.dependencyPointList = [];
		prisma.answer("$queryRaw", [ROW], []);
		await expect(postgres?.probe()).resolves.toMatchObject({ up: true, stats: { growthBytesPerDay: null } });
		await close();
	});

	it("counts every registered queue when Redis is configured", async () => {
		const queues = new Map([[QUEUE_NAMES.emailSend, new FakeQueue(QUEUE_NAMES.emailSend, { waiting: 2 })]]);
		const { moduleRef, close } = await moduleRefOver(queueProviders(queues));

		const [, , probe] = dependencyProbes(
			createTestTypedConfig(REDIS_ENV),
			new OperationsStore(),
			new RecordingPrisma().transactions(),
			null,
			kafka,
			moduleRef,
			new FakeClock(NOW),
		);

		await expect(probe?.probe()).resolves.toMatchObject({ up: true, stats: { queues: ALL_QUEUE_NAMES.map((name: QueueName): object => ({ name })) } });
		await close();
	});
});

describe("cloudServerFacts and queueAdmin", () => {
	it("builds the cloud registry from the configured tokens", () => {
		expect(cloudServerFacts(createTestTypedConfig())).toBeInstanceOf(CloudServerFactsRegistry);
	});

	it("has no queues to administer without Redis, and BullMQ's registered queues with it", async () => {
		const job = failedJob();
		const queues = new Map([[QUEUE_NAMES.emailSend, new FakeQueue(QUEUE_NAMES.emailSend, { waiting: 1, failed: 1 }, [job])]]);
		const { moduleRef, close } = await moduleRefOver(queueProviders(queues));

		expect(queueAdmin(createTestTypedConfig(), moduleRef)).toBeInstanceOf(UnavailableQueueAdmin);
		const admin = queueAdmin(createTestTypedConfig(REDIS_ENV), moduleRef);
		expect(admin).toBeInstanceOf(BullMqQueueAdmin);
		await expect(admin.failedJobs(QUEUE_NAMES.emailSend, 10)).resolves.toMatchObject({ total: 1, jobs: [{ id: "job-1" }] });
		await close();
	});
});

describe("BullMqQueueAdmin", () => {
	const WINDOW_MINUTES = 60;

	it("snapshots each queue: its counts (a missing count as zero), whether it is paused and its jobs in the window", async () => {
		const email = new FakeQueue(QUEUE_NAMES.emailSend, { waiting: 3, active: 1, delayed: 2, failed: 4 });
		const backups = new FakeQueue(QUEUE_NAMES.operationsBackup);
		const queues = new Map<QueueName, FakeQueue>([
			[QUEUE_NAMES.emailSend, email],
			[QUEUE_NAMES.operationsBackup, backups],
		]);
		const admin = new BullMqQueueAdmin([QUEUE_NAMES.emailSend, QUEUE_NAMES.operationsBackup], (name: QueueName): AdministeredQueue => queues.get(name) ?? email);

		await expect(admin.snapshots(WINDOW_MINUTES, epochMs(NOW))).resolves.toStrictEqual([
			{ name: QUEUE_NAMES.emailSend, waiting: 3, active: 1, delayed: 2, failed: 4, paused: false, completedInWindow: 4, failedInWindow: 1 },
			{ name: QUEUE_NAMES.operationsBackup, waiting: 0, active: 0, delayed: 0, failed: 0, paused: true, completedInWindow: 4, failedInWindow: 1 },
		]);
	});

	it("lists the failed jobs, filling in what BullMQ leaves out", async () => {
		const queue = new FakeQueue(QUEUE_NAMES.emailSend, {}, [failedJob(), unnamedJob()]);
		const admin = new BullMqQueueAdmin([QUEUE_NAMES.emailSend], (): AdministeredQueue => queue);

		await expect(admin.failedJobs(QUEUE_NAMES.emailSend, 25)).resolves.toStrictEqual({
			total: 2,
			jobs: [
				{ id: "job-1", name: "send", failedReason: "SMTP refused", attemptsMade: 3, maxAttempts: 5, createdAt: NOW - MINUTE_MS, failedAt: NOW },
				{ id: "", name: "send", failedReason: null, attemptsMade: 3, maxAttempts: 1, createdAt: NOW - MINUTE_MS, failedAt: null },
			],
		});
		expect(queue.asked).toStrictEqual(["failed 0-24"]);
	});

	it("retries or discards a job only while it is failed", async () => {
		const failed = failedJob({ id: "failed" });
		const waiting = failedJob({ id: "waiting" }, false);
		const queue = new FakeQueue(QUEUE_NAMES.emailSend, {}, [failed, waiting]);
		const admin = new BullMqQueueAdmin([QUEUE_NAMES.emailSend], (): AdministeredQueue => queue);

		await expect(admin.retry(QUEUE_NAMES.emailSend, "failed")).resolves.toBe("done");
		await expect(admin.discard(QUEUE_NAMES.emailSend, "failed")).resolves.toBe("done");
		await expect(admin.retry(QUEUE_NAMES.emailSend, "waiting")).resolves.toBe("not-failed");
		await expect(admin.discard(QUEUE_NAMES.emailSend, "waiting")).resolves.toBe("not-failed");
		await expect(admin.retry(QUEUE_NAMES.emailSend, "gone")).resolves.toBe("not-failed");

		expect(failed.actions).toStrictEqual(["retry", "remove"]);
		expect(waiting.actions).toStrictEqual([]);
	});
});

describe("opsLiveStore", () => {
	it("keeps the live numbers in Redis when the API has it, in memory otherwise", () => {
		const config = createTestTypedConfig();

		expect(opsLiveStore(null, config)).toBeInstanceOf(InMemoryOpsLiveStore);
		expect(opsLiveStore(new MapRedis(), config)).toBeInstanceOf(RedisOpsLiveStore);
	});
});

describe("OperationsScheduler", () => {
	/** Each collaborator call, in order; `failing` names the calls that reject. */
	function scheduled(failing: ReadonlySet<string> = new Set()): { readonly scheduler: OperationsScheduler; readonly calls: string[]; readonly registry: SchedulerRegistry } {
		const calls: string[] = [];
		const step =
			<TResult>(name: string, result: TResult) =>
			(): Promise<TResult> => {
				calls.push(name);
				return failing.has(name) ? Promise.reject(new Error(`${name} failed`)) : Promise.resolve(result);
			};
		const registry = new SchedulerRegistry();
		const scheduler = new OperationsScheduler(
			registry,
			{ tick: step("tick", undefined), leave: step("leave", undefined) },
			{ collectMinute: step("collect", true) },
			{ maintain: step("maintain", null) },
			{ scheduledCheck: step("backups", null) },
			{ scheduleIfDue: step("drill", false) },
		);
		return { scheduler, calls, registry };
	}

	beforeEach(() => {
		vi.useFakeTimers();
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it("beats every sample interval, collects every minute and runs the hourly work a minute after boot and then hourly", async () => {
		const { scheduler, calls, registry } = scheduled();
		scheduler.onModuleInit();

		await vi.advanceTimersByTimeAsync(OPS_SAMPLE_INTERVAL_MS);
		expect(calls).toStrictEqual(["tick"]);

		await vi.advanceTimersByTimeAsync(OPS_MINUTE_MS - OPS_SAMPLE_INTERVAL_MS);
		expect(calls.filter((call: string): boolean => call !== "tick")).toStrictEqual(["collect", "maintain", "backups", "drill"]);

		calls.length = 0;
		await vi.advanceTimersByTimeAsync(OPS_HOUR_MS - OPS_MINUTE_MS);
		expect(calls.filter((call: string): boolean => ["maintain", "backups", "drill"].includes(call))).toStrictEqual(["maintain", "backups", "drill"]);
		expect(registry.getIntervals()).toStrictEqual(["operations.heartbeat", "operations.minute", "operations.hour"]);

		await scheduler.beforeApplicationShutdown();
		expect(registry.getIntervals()).toStrictEqual([]);
		await scheduler.beforeApplicationShutdown();
		await scheduler.onApplicationShutdown();
		expect([...calls].pop()).toBe("leave");
	});

	it("logs a failed tick, and a failed leave, without rejecting", async () => {
		const { scheduler } = scheduled(new Set(["tick", "leave"]));
		scheduler.onModuleInit();

		await vi.advanceTimersByTimeAsync(OPS_SAMPLE_INTERVAL_MS);
		await scheduler.beforeApplicationShutdown();
		await scheduler.onApplicationShutdown();

		expect(errors.mock.calls).toMatchObject([[{ event: "operations.heartbeat.failed", error: "tick failed" }], [{ event: "operations.leave.failed", error: "leave failed" }]]);
	});
});

describe("apiInstanceReporter", () => {
	it("starts the sampler, and reports the instance's samples, finished minutes and database pool", async () => {
		const started: string[] = [];
		const sample: ProcessSample = { cpuPercent: 12, rssBytes: 100, heapUsedBytes: 50, heapTotalBytes: 80, eventLoopLagP99Ms: 2, gcPauseMs: 1, activeHandles: 9 };
		const sampler = {
			start: (): void => {
				started.push("start");
			},
			sample: (): ProcessSample => sample,
		};
		const clock = new FakeClock(NOW);
		const live = new FakeLiveStore();
		const store = new OperationsStore();
		const requests = new RequestMetricsRecorder();
		const prisma = { connectionPool: (): { totalCount: number; idleCount: number; waitingCount: number } => ({ totalCount: 10, idleCount: 7, waitingCount: 2 }) };

		const reporter = apiInstanceReporter(clock, live, store, requests, prisma, sampler);
		await reporter.tick();
		requests.record("GET /rewards", 200, 15);
		clock.current += MINUTE_MS;
		await reporter.tick();

		expect(started).toStrictEqual(["start"]);
		expect(await live.instances()).toMatchObject([{ service: "api", pid: process.pid, cpuPercent: 12, dbPoolInUse: 3, dbPoolWaiting: 2, requestsPerMinute: 1 }]);
		expect(store.history.instanceWrites).toMatchObject([{ point: { requestCount: 1, cpuPercentAvg: 12 } }]);
	});
});
