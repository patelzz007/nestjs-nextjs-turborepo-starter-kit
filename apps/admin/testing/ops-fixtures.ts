// Fixtures for the operations console's tests: a reporting server, an API instance, every dependency's latest check
// and an open alert. Each is parsed by the shared schema the API answers with, so a fixture the contract would refuse
// fails here first.

import {
	epochMs,
	type EpochMs,
	LoadTestRunSchema,
	type LoadTestRun,
	OpsAlertSchema,
	OpsDependencyStatusSchema,
	OpsInstanceSchema,
	OpsServerDetailSchema,
	OpsServerLiveSchema,
	OpsServerPointSchema,
	OpsServerSummarySchema,
	type OpsAlert,
	type OpsDependencyStatus,
	type OpsInstance,
	type OpsServerDetail,
	type OpsServerLive,
	type OpsServerSummary,
} from "@workspace/shared";

/** The clock every operations fixture is stamped with. */
export const OPS_FIXTURE_NOW: EpochMs = epochMs(1_790_812_800_000);
export const SERVER_ID = "0193b9f4-6f2a-7c4e-9a1d-3c5e7f9b2a01";

const GIB = 1_073_741_824;

/** A live sample: a busy-ish two-core box with one disk and two top processes. */
export function serverLive(fields: Partial<OpsServerLive> = {}): OpsServerLive {
	return OpsServerLiveSchema.parse({
		sampledAt: OPS_FIXTURE_NOW,
		cpuPercent: 42,
		perCorePercent: [40, 44],
		stealPercent: 1,
		iowaitPercent: 2,
		load1: 0.8,
		load5: 0.6,
		load15: 0.5,
		memoryUsedBytes: 3 * GIB,
		memoryTotalBytes: 4 * GIB,
		swapUsedBytes: 0,
		swapTotalBytes: GIB,
		disks: [{ mount: "/", usedBytes: 40 * GIB, totalBytes: 80 * GIB, inodesPercent: 12 }],
		diskReadBytesPerSec: 1024,
		diskWriteBytesPerSec: 2048,
		diskReadIops: 3,
		diskWriteIops: 5,
		netRxBytesPerSec: 4096,
		netTxBytesPerSec: 8192,
		tcpConnections: 120,
		openFiles: 900,
		processCount: 140,
		topProcesses: [
			{ pid: 101, name: "node", cpuPercent: 30, memoryBytes: GIB },
			{ pid: 202, name: "postgres", cpuPercent: 8, memoryBytes: 512 * 1_048_576 },
		],
		...fields,
	});
}

/** web-01 on DigitalOcean, reporting now. */
export function serverSummary(fields: Partial<OpsServerSummary> = {}): OpsServerSummary {
	return OpsServerSummarySchema.parse({
		id: SERVER_ID,
		name: "web-01",
		provider: "DIGITALOCEAN",
		providerServerId: "512345678",
		health: "UP",
		hostname: "web-01.internal",
		os: "Ubuntu 24.04",
		cpuModel: "Intel Xeon",
		cpuCores: 2,
		memoryTotalBytes: 4 * GIB,
		uptimeSeconds: 86_400,
		lastSeenAt: OPS_FIXTURE_NOW,
		live: serverLive(),
		openAlerts: 0,
		...fields,
	});
}

/** The same server with everything its page shows, including the cloud's view of it. */
export function serverDetail(fields: Partial<OpsServerDetail> = {}): OpsServerDetail {
	return OpsServerDetailSchema.parse({
		...serverSummary(),
		kernel: "6.8.0",
		agentVersion: "1.4.0",
		tokenPrefix: "ops_ab12",
		registeredAt: OPS_FIXTURE_NOW - 86_400_000,
		cloud: {
			provider: "DIGITALOCEAN",
			name: "web-01",
			region: "sgp1",
			plan: "s-2vcpu-4gb",
			vcpus: 2,
			memoryMb: 4096,
			diskGb: 80,
			status: "active",
			running: true,
			publicIpv4: "203.0.113.10",
			createdAt: OPS_FIXTURE_NOW - 86_400_000,
		},
		cloudError: null,
		...fields,
	});
}

/** One API process, healthy. */
export function opsInstance(fields: Partial<OpsInstance> = {}): OpsInstance {
	return OpsInstanceSchema.parse({
		instanceId: "api-web-01-4242",
		service: "api",
		hostname: "web-01.internal",
		pid: 4242,
		version: "1.0.0",
		startedAt: OPS_FIXTURE_NOW - 3_600_000,
		sampledAt: OPS_FIXTURE_NOW,
		cpuPercent: 12,
		rssBytes: 512 * 1_048_576,
		heapUsedBytes: 200 * 1_048_576,
		heapTotalBytes: 256 * 1_048_576,
		eventLoopLagP99Ms: 4,
		gcPauseMs: 2,
		activeHandles: 30,
		dbPoolInUse: 3,
		dbPoolWaiting: 0,
		requestsPerMinute: 600,
		serverErrorsPerMinute: 1,
		clientErrorsPerMinute: 4,
		latencyP50Ms: 12,
		latencyP95Ms: 80,
		latencyP99Ms: 140,
		slowestEndpoints: [{ endpoint: "GET /rewards", p95Ms: 120, count: 300 }],
		health: "UP",
		...fields,
	});
}

/** Every dependency's latest check: each kind of figures once, plus one not used and one not answering. */
export function opsDependencies(): readonly OpsDependencyStatus[] {
	const checked = { health: "UP", configured: true, latencyMs: 3, checkedAt: OPS_FIXTURE_NOW, error: null };
	return [
		{
			...checked,
			dependency: "POSTGRES",
			stats: {
				dependency: "POSTGRES",
				connectionsUsed: 12,
				connectionsMax: 100,
				cacheHitPercent: 99,
				sizeBytes: 2 * GIB,
				growthBytesPerDay: 1_048_576,
				largestTables: [],
				longestQuerySeconds: 1,
				slowQueries: 0,
				deadlocks: 0,
			},
		},
		{
			...checked,
			dependency: "REDIS",
			stats: { dependency: "REDIS", usedMemoryBytes: 64 * 1_048_576, maxMemoryBytes: null, hitRatePercent: 98, evictedKeys: 0, opsPerSecond: 250, connectedClients: 8 },
		},
		{ ...checked, dependency: "QUEUES", stats: { dependency: "QUEUES", queues: [{ name: "email", waiting: 2, active: 1, delayed: 1, failed: 3 }] } },
		{ ...checked, dependency: "KAFKA", stats: { dependency: "KAFKA", brokers: 1, consumerLag: null } },
		{ ...checked, health: "DOWN", latencyMs: null, dependency: "RABBITMQ", stats: { dependency: "RABBITMQ", connected: false } },
		{
			...checked,
			dependency: "ENDPOINTS",
			stats: {
				dependency: "ENDPOINTS",
				endpoints: [
					{ url: "https://example.com", up: true, status: 200, latencyMs: 90, tlsDaysLeft: 60 },
					{ url: "https://admin.example.com", up: false, status: null, latencyMs: null, tlsDaysLeft: null },
				],
			},
		},
	].map((status) => OpsDependencyStatusSchema.parse(status));
}

/** A dependency the deployment does not use, and one that did not answer. */
export function quietDependencies(): readonly OpsDependencyStatus[] {
	const base = { health: "UNKNOWN", latencyMs: null, checkedAt: OPS_FIXTURE_NOW, stats: null };
	return [
		OpsDependencyStatusSchema.parse({ ...base, dependency: "KAFKA", configured: false, error: null }),
		OpsDependencyStatusSchema.parse({ ...base, dependency: "RABBITMQ", configured: true, error: "connect ECONNREFUSED" }),
		OpsDependencyStatusSchema.parse({ ...base, dependency: "REDIS", configured: true, error: null }),
		OpsDependencyStatusSchema.parse({ ...base, dependency: "KAFKA", configured: true, error: null, stats: { dependency: "KAFKA", brokers: 3, consumerLag: 7 } }),
		OpsDependencyStatusSchema.parse({ ...base, dependency: "RABBITMQ", configured: true, error: null, stats: { dependency: "RABBITMQ", connected: true } }),
	];
}

/** A server's history: `count` minutes ending now, CPU climbing from 20% by `step` a minute (never past 100%). */
export function serverHistory(count: number, step = 2): object {
	const points = Array.from({ length: count }, (_unused, minute) =>
		OpsServerPointSchema.parse({
			bucketStart: OPS_FIXTURE_NOW - (count - minute) * 60_000,
			cpuPercentAvg: Math.min(100, 20 + minute * step),
			cpuPercentMax: Math.min(100, 30 + minute * step),
			stealPercentAvg: null,
			iowaitPercentAvg: null,
			load1Avg: 0.5,
			memoryUsedBytes: 2 * GIB,
			memoryTotalBytes: 4 * GIB,
			memoryPercentMax: 50,
			swapUsedBytes: 0,
			diskUsedBytes: 40 * GIB,
			diskTotalBytes: 80 * GIB,
			diskPercentMax: Math.min(100, 50 + minute),
			inodesPercentMax: null,
			diskReadBytesPerSec: 0,
			diskWriteBytesPerSec: 0,
			netRxBytesPerSec: 0,
			netTxBytesPerSec: 0,
			tcpConnections: 100,
			processCount: 120,
		}),
	);
	return { range: "24h", resolution: "MINUTE", from: OPS_FIXTURE_NOW - count * 60_000, to: OPS_FIXTURE_NOW, points };
}

/** A finished, passing run of the marketplace scenario. */
export function loadTestRun(fields: Partial<LoadTestRun> = {}): LoadTestRun {
	return LoadTestRunSchema.parse({
		id: "0193b9f4-6f2a-7c4e-9a1d-3c5e7f9b2c01",
		name: "Marketplace before the release",
		target: "SCENARIO",
		scenario: "browse-marketplace",
		endpoint: null,
		mixWeights: null,
		shape: "RAMP",
		virtualUsers: 50,
		requestsPerSecond: 100,
		durationSeconds: 120,
		thresholdP95Ms: 300,
		thresholdErrorPercent: 1,
		status: "PASSED",
		requestedByName: "Ada",
		createdAt: OPS_FIXTURE_NOW - 600_000,
		startedAt: OPS_FIXTURE_NOW - 590_000,
		finishedAt: OPS_FIXTURE_NOW - 470_000,
		abortReason: null,
		totalRequests: 12_000,
		failedRequests: 3,
		p50Ms: 40,
		p95Ms: 180,
		p99Ms: 260,
		peakRps: 101.4,
		error: null,
		...fields,
	});
}

/** CPU high on web-01, still open. */
export function opsAlert(fields: Partial<OpsAlert> = {}): OpsAlert {
	return OpsAlertSchema.parse({
		id: "0193b9f4-6f2a-7c4e-9a1d-3c5e7f9b2b01",
		subjectKind: "SERVER",
		subjectId: SERVER_ID,
		subjectName: "web-01",
		rule: "CPU_HIGH",
		openedAt: OPS_FIXTURE_NOW - 600_000,
		resolvedAt: null,
		thresholdValue: 90,
		peakValue: 97,
		lastValue: 93,
		message: "CPU above 90% for 5 minutes",
		...fields,
	});
}
