import { API_VERSION, epochMs, OPS_HOUR_MS, OPS_HOUR_RETENTION_MS, OPS_MINUTE_RETENTION_MS, type OpsDependency, type OpsDependencyStats } from "@workspace/shared";
import { describe, expect, it } from "vitest";

import type { DependencyProbe, DependencyProbeResult } from "../ports/dependency-probe.port";
import { HistoryMaintainer } from "../services/history-maintainer";
import { InstanceReporter, type InstanceMinuteRequests, type InstanceSample } from "../services/instance-reporter";
import { OperationsMonitor } from "../services/operations-monitor";
import { FakeClock, FakeLiveStore, serverRecord, superAdminActor } from "./fakes/operations.fakes";
import { alertRecord, dependencyPoint, instanceLive, instancePoint, OperationsStore, serverLiveSample, serverPoint } from "./fakes/operations-store.fakes";

const NOW = Date.UTC(2026, 10, 1, 2, 0, 30);
const MINUTE_MS = 60_000;
const GIB = 1_073_741_824;
const SERVER_A = "11111111-1111-4111-8111-111111111111";
const SERVER_B = "22222222-2222-4222-8222-222222222222";
const SERVER_C = "33333333-3333-4333-8333-333333333333";

class StaticProbe implements DependencyProbe {
	public constructor(
		public readonly dependency: OpsDependency,
		private readonly result: DependencyProbeResult,
	) {}

	public probe(): Promise<DependencyProbeResult> {
		return Promise.resolve(this.result);
	}
}

function up(dependency: OpsDependency, stats: OpsDependencyStats): StaticProbe {
	return new StaticProbe(dependency, { configured: true, up: true, latencyMs: 4, stats });
}

const HEALTHY_PROBES: readonly DependencyProbe[] = [
	up("POSTGRES", {
		dependency: "POSTGRES",
		connectionsUsed: 12,
		connectionsMax: 100,
		cacheHitPercent: 99,
		sizeBytes: 5_000,
		growthBytesPerDay: null,
		largestTables: [],
		longestQuerySeconds: null,
		slowQueries: 0,
		deadlocks: 0,
	}),
	up("REDIS", { dependency: "REDIS", usedMemoryBytes: 2_048, maxMemoryBytes: null, hitRatePercent: null, evictedKeys: 0, opsPerSecond: 10, connectedClients: 7 }),
	up("QUEUES", {
		dependency: "QUEUES",
		queues: [
			{ name: "emails", waiting: 3, active: 1, delayed: 2, failed: 1 },
			{ name: "exports", waiting: 1, active: 0, delayed: 0, failed: 4 },
		],
	}),
	up("KAFKA", { dependency: "KAFKA", brokers: 3, consumerLag: 42 }),
	up("RABBITMQ", { dependency: "RABBITMQ", connected: true }),
	up("ENDPOINTS", {
		dependency: "ENDPOINTS",
		endpoints: [
			{ url: "https://down.example.test", up: false, status: null, latencyMs: null, tlsDaysLeft: null },
			{ url: "https://expiring.example.test", up: true, status: 200, latencyMs: 40, tlsDaysLeft: 3 },
		],
	}),
];

function monitor(store: OperationsStore, live: FakeLiveStore, probes: readonly DependencyProbe[]): OperationsMonitor {
	return new OperationsMonitor({ uow: store, live, probes, clock: new FakeClock(NOW), actor: superAdminActor(), adminAppUrl: "https://admin.example.test" });
}

describe("OperationsMonitor.collectMinute", () => {
	it("records each configured dependency's minute with its own figures", async () => {
		const store = new OperationsStore();

		expect(await monitor(store, new FakeLiveStore(), HEALTHY_PROBES).collectMinute()).toBe(true);

		const minute = epochMs(Date.UTC(2026, 10, 1, 2, 0));
		const figures = { upPercent: 100, latencyMsAvg: 4, bucketStart: minute };
		const none = { connectionsUsed: null, sizeBytes: null, memoryUsedBytes: null, backlog: null, failed: null };
		expect(store.history.dependencyWrites).toEqual([
			{ dependency: "POSTGRES", point: { ...figures, ...none, connectionsUsed: 12, sizeBytes: 5_000 } },
			{ dependency: "REDIS", point: { ...figures, ...none, connectionsUsed: 7, memoryUsedBytes: 2_048 } },
			{ dependency: "QUEUES", point: { ...figures, ...none, backlog: 6, failed: 5 } },
			{ dependency: "KAFKA", point: { ...figures, ...none, backlog: 42 } },
			{ dependency: "RABBITMQ", point: { ...figures, ...none } },
			{ dependency: "ENDPOINTS", point: { ...figures, ...none } },
		]);
	});

	it("opens, updates and resolves alerts, and tells the people and the extra addresses in the same unit of work", async () => {
		const store = new OperationsStore();
		const live = new FakeLiveStore();
		store.servers.seed(serverRecord({ id: SERVER_A, name: "web-a" }), "hash-a");
		store.servers.seed(serverRecord({ id: SERVER_B, name: "web-b" }), "hash-b");
		store.servers.seed(serverRecord({ id: SERVER_C, name: "web-c" }), "hash-c");
		await live.putServerLive(SERVER_A, serverLiveSample({ memoryUsedBytes: 3.8 * GIB, memoryTotalBytes: 4 * GIB, disks: [] }));
		await live.putServerLive(SERVER_C, serverLiveSample());
		store.history.recentCpu.set(SERVER_C, [95, 96, 97, 98, 99]);
		const memoryAlert = alertRecord({
			id: "019a0000-0000-7000-8000-0000000000a1",
			subjectKind: "SERVER",
			subjectId: SERVER_A,
			subjectName: "web-a",
			rule: "MEMORY_HIGH",
			peakValue: 91,
		});
		const redisAlert = alertRecord({ id: "019a0000-0000-7000-8000-0000000000a2" });
		store.alerts.rows.push(memoryAlert, redisAlert);
		store.recipients.people = [{ userId: "019a0000-0000-7000-8000-000000000004", email: "Person@Example.test" }];
		store.settings.settings = { ...store.settings.settings, alerts: { ...store.settings.settings.alerts, extraRecipients: ["ops@example.test", "person@example.test"] } };

		await monitor(store, live, HEALTHY_PROBES).collectMinute();

		const opened = store.alerts.rows.slice(2).map((alert) => [alert.subjectKind, alert.subjectName, alert.rule]);
		expect(opened).toEqual([
			["SERVER", "web-c", "CPU_HIGH"],
			["ENDPOINT", "https://down.example.test", "ENDPOINT_DOWN"],
			["ENDPOINT", "https://expiring.example.test", "TLS_EXPIRING"],
		]);
		expect(store.alerts.updates).toEqual([{ alertId: memoryAlert.id, lastValue: 95, peakValue: 95 }]);
		expect(store.alerts.notified).toEqual([...store.alerts.rows.slice(2).map((alert) => `${alert.id} open`), `${redisAlert.id} resolve`]);
		expect(store.notifications.dedupeKeys).toHaveLength(4);
		expect(store.emails.sent).toHaveLength(4);
		expect(store.emails.sent.every((line) => line.endsWith(" ops@example.test"))).toBe(true);
	});

	it("forgets an instance its service restarted on the same host, after the alerts commit", async () => {
		const store = new OperationsStore();
		const live = new FakeLiveStore();
		await live.putInstance(instanceLive({ instanceId: "old", startedAt: epochMs(NOW - 60 * MINUTE_MS), sampledAt: epochMs(NOW - 10 * MINUTE_MS) }));
		await live.putInstance(instanceLive({ instanceId: "new", startedAt: epochMs(NOW - 5 * MINUTE_MS), sampledAt: epochMs(NOW) }));

		await monitor(store, live, []).collectMinute();

		expect([...live.instanceMap.keys()]).toEqual(["new"]);
		expect(store.alerts.rows).toEqual([]);
	});

	it("records a down dependency as down with its error, opens its alert, and skips one this deployment does not use", async () => {
		const store = new OperationsStore();
		const live = new FakeLiveStore();
		const probes = [
			new StaticProbe("KAFKA", { configured: true, up: false, latencyMs: null, error: "no brokers answered" }),
			new StaticProbe("RABBITMQ", { configured: false }),
		];

		await monitor(store, live, probes).collectMinute();

		expect((await live.dependencies()).map((status) => [status.dependency, status.health, status.error, status.stats])).toEqual([
			["KAFKA", "DOWN", "no brokers answered", null],
			["RABBITMQ", "UNKNOWN", null, null],
		]);
		expect(store.history.dependencyWrites.map((write) => [write.dependency, write.point.upPercent, write.point.backlog])).toEqual([["KAFKA", 0, null]]);
		expect(store.alerts.rows.map((alert) => alert.message)).toEqual(["KAFKA is down: no brokers answered"]);
	});

	it("runs the minute on one instance only", async () => {
		const store = new OperationsStore();
		const live = new FakeLiveStore();

		expect(await monitor(store, live, []).collectMinute()).toBe(true);
		expect(await monitor(store, live, []).collectMinute()).toBe(false);
	});
});

const SAMPLE: InstanceSample = { cpuPercent: 10, rssBytes: 200.4, heapUsedBytes: 100.6, heapTotalBytes: 300, eventLoopLagP99Ms: 3, gcPauseMs: 2, activeHandles: 9 };
const REQUESTS: InstanceMinuteRequests = { count: 40, serverErrors: 1, clientErrors: 2, p50Ms: 12, p95Ms: 40, p99Ms: 70, slowestEndpoints: [] };

function reporter(store: OperationsStore, live: FakeLiveStore, clock: FakeClock, pool: { readonly inUse: number; readonly waiting: number } | null): InstanceReporter {
	return new InstanceReporter({
		service: "api",
		hostname: "api-host",
		pid: 4_242,
		clock,
		live,
		uow: store,
		actor: superAdminActor(),
		sample: (): InstanceSample => SAMPLE,
		takeMinuteRequests: (): InstanceMinuteRequests => REQUESTS,
		dbPool: () => pool,
	});
}

describe("InstanceReporter", () => {
	it("beats with its live numbers, without a pool reading where it has no database pool", async () => {
		const store = new OperationsStore();
		const live = new FakeLiveStore();
		const instance = reporter(store, live, new FakeClock(NOW), null);

		await instance.tick();

		expect(instance.instanceId).toBe(`api-host:4242:${String(NOW)}`);
		expect(live.instanceMap.get(instance.instanceId)).toMatchObject({
			service: "api",
			pid: 4_242,
			version: API_VERSION,
			cpuPercent: 10,
			dbPoolInUse: null,
			requestsPerMinute: 0,
		});
		expect(store.history.instanceWrites).toEqual([]);
	});

	it("closes the finished minute into the history when the clock moves on, and reports that minute's requests", async () => {
		const store = new OperationsStore();
		const live = new FakeLiveStore();
		const clock = new FakeClock(NOW);
		const instance = reporter(store, live, clock, { inUse: 3, waiting: 1 });

		await instance.tick();
		await instance.tick();
		clock.current = NOW + MINUTE_MS;
		await instance.tick();

		expect(store.history.instanceWrites).toEqual([
			{
				identity: { instanceId: instance.instanceId, service: "api", hostname: "api-host", version: API_VERSION },
				point: {
					bucketStart: Date.UTC(2026, 10, 1, 2, 0),
					cpuPercentAvg: 10,
					cpuPercentMax: 10,
					rssBytes: 200,
					heapUsedBytes: 101,
					eventLoopLagP99Ms: 3,
					gcPauseMs: 4,
					requestCount: 40,
					serverErrorCount: 1,
					clientErrorCount: 2,
					latencyP50Ms: 12,
					latencyP95Ms: 40,
					latencyP99Ms: 70,
				},
			},
		]);
		expect(live.instanceMap.get(instance.instanceId)).toMatchObject({ dbPoolInUse: 3, dbPoolWaiting: 1, requestsPerMinute: 40, latencyP95Ms: 40 });
	});

	it("writes nothing for a minute it took no sample in, and leaves the list on a clean shutdown", async () => {
		const store = new OperationsStore();
		const live = new FakeLiveStore();
		const clock = new FakeClock(NOW);
		const instance = reporter(store, live, clock, null);

		clock.current = NOW + MINUTE_MS;
		await instance.tick();
		expect(store.history.instanceWrites).toEqual([]);

		await instance.leave();
		expect(live.instanceMap.size).toBe(0);
	});
});

describe("HistoryMaintainer.maintain", () => {
	const hourStart = Date.UTC(2026, 10, 1, 1, 0);

	it("rolls the past hour up per server, instance and dependency, prunes old rows and forgets long-gone instances", async () => {
		const store = new OperationsStore();
		const live = new FakeLiveStore();
		store.history.serverMinutes.set(SERVER_A, [serverPoint(hourStart), serverPoint(hourStart + MINUTE_MS)]);
		store.history.serverMinutes.set(SERVER_B, []);
		const identity = { instanceId: "api-host:1:1", service: "api", hostname: "api-host", version: "1.0.0" };
		store.history.instanceMinutes.set("api-host:1:1", { identity, points: [instancePoint(hourStart)] });
		store.history.instanceMinutes.set("api-host:2:2", { identity: { ...identity, instanceId: "api-host:2:2" }, points: [] });
		store.history.dependencyMinutes.set("POSTGRES", [dependencyPoint(hourStart)]);
		store.history.dependencyMinutes.set("REDIS", []);
		store.history.prunedPerCall = 2;
		await live.putInstance(instanceLive({ instanceId: "gone", sampledAt: epochMs(NOW - 25 * OPS_HOUR_MS) }));
		await live.putInstance(instanceLive({ instanceId: "here", sampledAt: epochMs(NOW) }));

		const summary = await new HistoryMaintainer(store, live, new FakeClock(NOW), superAdminActor()).maintain();

		expect(summary).toEqual({ hourStart, rolledUp: 3, pruned: 4, forgottenInstances: 1 });
		expect(store.history.writes).toEqual([`server ${SERVER_A} HOUR`, "instance api-host:1:1 HOUR", "dependency POSTGRES HOUR"]);
		expect(store.history.prunes).toEqual([
			{ resolution: "MINUTE", before: NOW - OPS_MINUTE_RETENTION_MS },
			{ resolution: "HOUR", before: NOW - OPS_HOUR_RETENTION_MS },
		]);
	});

	it("leaves an hour another instance already maintained", async () => {
		const store = new OperationsStore();
		const live = new FakeLiveStore();
		await new HistoryMaintainer(store, live, new FakeClock(NOW), superAdminActor()).maintain();

		await expect(new HistoryMaintainer(store, live, new FakeClock(NOW), superAdminActor()).maintain()).resolves.toBeNull();
	});
});
