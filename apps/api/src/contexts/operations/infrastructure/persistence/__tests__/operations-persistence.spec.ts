import { epochMs, OPS_DEFAULT_ALERT_SETTINGS, type OpsServerPoint } from "@workspace/shared";
import { describe, expect, it } from "vitest";

import { RecordingPrisma } from "../../../../../../e2e/support/recording-prisma";
import { systemActor } from "../../../../../platform/application/actor-context";
import { TransactionalEventCollector } from "@kit/core";
import { USER_OWNED_DATA_SCOPE } from "../../../../../platform/infrastructure/unit-of-work/actor-to-rls-context";
import { PrismaReadExecutor } from "../../../../../platform/infrastructure/unit-of-work/prisma-read-executor";
import type { NotificationsTransactionalPorts } from "../../../../notifications/public-api";
import { dependencyPoint, instancePoint, serverPoint } from "../../../application/__tests__/fakes/operations-store.fakes";
import type { NewLoadTestRun } from "../../../application/ports/operations-repositories.port";
import { OPS_CONSOLE_READ_OPERATION, STATUS_PUBLIC_READ_OPERATION } from "../../../application/ports/operations.tokens";
import { PrismaLoadTestTenant } from "../../load-test/prisma-load-test-tenant";
import { createOperationsReadScope, OperationsScopeFactory } from "../operations-scope.factory";
import { PrismaOperationsReads } from "../prisma-operations.reads";
import { PrismaLoadTestRepository } from "../prisma-load-test.repository";
import { PrismaOpsAlertRecipientsReader, PrismaOpsAlertRepository } from "../prisma-ops-alert.repository";
import { PrismaOpsBackupRepository } from "../prisma-ops-backup.repository";
import { PrismaOpsHistoryRepository } from "../prisma-ops-history.repository";
import { PrismaOpsRestoreDrillRepository } from "../prisma-ops-restore-drill.repository";
import { PrismaOpsServerRepository } from "../prisma-ops-server.repository";
import { PrismaOpsSettingsRepository } from "../prisma-ops-settings.repository";
import { PrismaPublicStatusReads } from "../prisma-public-status.reads";
import { PrismaStatusIncidentRepository } from "../prisma-status-incident.repository";

const NOW = epochMs(Date.UTC(2026, 11, 1, 12, 0));
const MINUTE_MS = 60_000;
const USER_ID = "019a0000-0000-7000-8000-0000000000a1";
const OTHER_USER_ID = "019a0000-0000-7000-8000-0000000000a2";
const NOT_USED = new Error("not used by this test");
const actor = systemActor(OPS_CONSOLE_READ_OPERATION, "job", null, "Read the console", null);

function serverRow(overrides: object = {}): object {
	return {
		id: "server-1",
		name: "web-01",
		provider: "DIGITALOCEAN",
		providerServerId: "512",
		agentTokenPrefix: "ops_abc",
		lastSeenAt: null,
		agentVersion: null,
		hostname: null,
		os: null,
		kernel: null,
		cpuModel: null,
		cpuCores: null,
		memoryTotalBytes: null,
		uptimeSeconds: null,
		createdAt: BigInt(NOW),
		...overrides,
	};
}

/** A history row: the point's numbers, with the BigInt columns as the database stores them. */
function serverPointRow(serverId: string, point: OpsServerPoint): object {
	return {
		...point,
		serverId,
		bucketStart: BigInt(point.bucketStart),
		memoryUsedBytes: BigInt(point.memoryUsedBytes),
		memoryTotalBytes: BigInt(point.memoryTotalBytes),
		swapUsedBytes: BigInt(point.swapUsedBytes),
		diskUsedBytes: BigInt(point.diskUsedBytes),
		diskTotalBytes: BigInt(point.diskTotalBytes),
	};
}

function alertRow(overrides: object = {}): object {
	return {
		id: "alert-1",
		subjectKind: "SERVER",
		subjectId: "server-1",
		subjectName: "web-01",
		rule: "CPU_HIGH",
		openedAt: BigInt(NOW),
		resolvedAt: null,
		thresholdValue: 90,
		peakValue: 97,
		lastValue: 95,
		message: "CPU above 90%",
		...overrides,
	};
}

function backupRow(overrides: object = {}): object {
	return {
		id: "backup-1",
		status: "SUCCEEDED",
		trigger: "MANUAL",
		requestedById: USER_ID,
		createdAt: BigInt(NOW),
		startedAt: BigInt(NOW),
		finishedAt: BigInt(NOW + MINUTE_MS),
		sizeBytes: 4_096n,
		checksum: "abc",
		pgDumpVersion: "18.1",
		serverVersion: "18.1",
		pinned: false,
		error: null,
		storageContainer: "private",
		storagePath: "backups/2026/12/backup-1.dump",
		...overrides,
	};
}

function runRow(overrides: object = {}): object {
	return {
		id: "run-1",
		name: "Sign-in smoke",
		target: "SCENARIO",
		scenario: "sign-in",
		endpoint: null,
		mixWeights: null,
		shape: "CONSTANT",
		virtualUsers: 5,
		requestsPerSecond: 10,
		durationSeconds: 30,
		thresholdP95Ms: 500,
		thresholdErrorPercent: 1,
		status: "QUEUED",
		requestedById: USER_ID,
		createdAt: BigInt(NOW),
		startedAt: null,
		finishedAt: null,
		abortReason: null,
		abortRequestedAt: null,
		totalRequests: null,
		failedRequests: null,
		p50Ms: null,
		p95Ms: null,
		p99Ms: null,
		peakRps: null,
		error: null,
		...overrides,
	};
}

function incidentRow(overrides: object = {}): object {
	return {
		id: "incident-1",
		title: "API slow",
		impact: "MINOR",
		state: "INVESTIGATING",
		components: ["api"],
		startedAt: BigInt(NOW),
		resolvedAt: null,
		openedById: USER_ID,
		updates: [{ id: "update-1", state: "INVESTIGATING", message: "Looking into it", postedById: OTHER_USER_ID, postedAt: BigInt(NOW) }],
		...overrides,
	};
}

const NAMES = [
	{ id: USER_ID, fullName: "Ada Ops" },
	{ id: OTHER_USER_ID, fullName: "Grace Ops" },
];

describe("PrismaOpsServerRepository", () => {
	it("lists and finds live servers, mapping the BigInt columns", async () => {
		const reported = serverRow({ lastSeenAt: BigInt(NOW), memoryTotalBytes: 8_192n, uptimeSeconds: 60n, cpuCores: 4 });
		const prisma = new RecordingPrisma().answer("opsServer.findMany", [reported]).answer("opsServer.findFirst", null, reported);
		const servers = new PrismaOpsServerRepository(prisma.client);

		await expect(servers.list()).resolves.toMatchObject([{ id: "server-1", lastSeenAt: NOW, memoryTotalBytes: 8_192, uptimeSeconds: 60, createdAt: NOW }]);
		await expect(servers.find("server-1")).resolves.toBeNull();
		await expect(servers.findByTokenHash("hash")).resolves.toMatchObject({ id: "server-1" });
		await expect(new PrismaOpsServerRepository(new RecordingPrisma().client).findByTokenHash("hash")).resolves.toBeNull();
		await expect(new PrismaOpsServerRepository(new RecordingPrisma().answer("opsServer.findFirst", serverRow()).client).find("server-1")).resolves.toMatchObject({
			lastSeenAt: null,
			memoryTotalBytes: null,
		});
	});

	it("checks a name case-insensitively among live servers", async () => {
		const prisma = new RecordingPrisma().answer("opsServer.count", 1, 0);
		const servers = new PrismaOpsServerRepository(prisma.client);

		await expect(servers.isNameTaken("WEB-01")).resolves.toBe(true);
		await expect(servers.isNameTaken("web-02")).resolves.toBe(false);
		expect(prisma.firstCall("opsServer.count")).toStrictEqual([{ where: { name: { equals: "WEB-01", mode: "insensitive" }, isDeleted: false } }]);
	});

	it("registers, re-tokens, revokes and records a report", async () => {
		const prisma = new RecordingPrisma().answer("opsServer.create", serverRow()).answer("opsServer.update", serverRow({ agentTokenPrefix: "ops_new" }));
		const servers = new PrismaOpsServerRepository(prisma.client);

		await expect(servers.create({ name: "web-01", provider: "DIGITALOCEAN", providerServerId: "512", tokenHash: "hash", tokenPrefix: "ops_abc" })).resolves.toMatchObject({
			name: "web-01",
		});
		await expect(servers.replaceToken("server-1", { tokenHash: "hash-2", tokenPrefix: "ops_new" })).resolves.toMatchObject({ agentTokenPrefix: "ops_new" });
		await servers.revoke("server-1", NOW, USER_ID);
		await servers.recordReport("server-1", {
			agentVersion: "1.2.0",
			at: NOW,
			host: { hostname: "web-01", os: "Ubuntu", kernel: "6.8", cpuModel: "EPYC", cpuCores: 4, memoryTotalBytes: 8_192.4, uptimeSeconds: 59.6 },
		});

		expect(prisma.callsTo("opsServer.update")).toMatchObject([
			[{ where: { id: "server-1" }, data: { agentTokenHash: "hash-2" } }],
			[{ where: { id: "server-1" }, data: { isDeleted: true, deletedAt: BigInt(NOW), deletedBy: USER_ID } }],
			[{ where: { id: "server-1" }, data: { lastSeenAt: BigInt(NOW), memoryTotalBytes: 8_192n, uptimeSeconds: 60n } }],
		]);
	});
});

describe("PrismaOpsHistoryRepository", () => {
	const identity = { instanceId: "api-1", service: "api", hostname: "host-1", version: "1.0.0" };

	it("upserts each kind of point under its bucket, rounding byte counts", async () => {
		const prisma = new RecordingPrisma();
		const history = new PrismaOpsHistoryRepository(prisma.client);

		await history.putServerPoint("server-1", "MINUTE", serverPoint(NOW));
		await history.putInstancePoint(identity, "MINUTE", instancePoint(NOW));
		await history.putDependencyPoint("POSTGRES", "MINUTE", dependencyPoint(NOW, { sizeBytes: 1_000.6 }));
		await history.putDependencyPoint("REDIS", "HOUR", dependencyPoint(NOW));

		expect(prisma.operations()).toStrictEqual(["opsServerSample.upsert", "opsInstanceSample.upsert", "opsDependencySample.upsert", "opsDependencySample.upsert"]);
		expect(prisma.callsTo("opsDependencySample.upsert")).toMatchObject([
			[{ where: { dependency_resolution_bucketStart: { dependency: "POSTGRES", resolution: "MINUTE" } }, update: { sizeBytes: 1_001n, memoryUsedBytes: null } }],
			[{ where: { dependency_resolution_bucketStart: { dependency: "REDIS", resolution: "HOUR" } }, update: { sizeBytes: null } }],
		]);
	});

	it("reads each kind of point in a window, oldest first", async () => {
		const point = serverPoint(NOW);
		const prisma = new RecordingPrisma()
			.answer("opsServerSample.findMany", [serverPointRow("server-1", point)])
			.answer("opsInstanceSample.findMany", [{ ...instancePoint(NOW), ...identity, bucketStart: BigInt(NOW), rssBytes: 100n, heapUsedBytes: 50n }])
			.answer("opsDependencySample.findMany", [{ ...dependencyPoint(NOW), dependency: "POSTGRES", bucketStart: BigInt(NOW), sizeBytes: 9n, memoryUsedBytes: null }]);
		const history = new PrismaOpsHistoryRepository(prisma.client);

		await expect(history.serverPoints("server-1", "MINUTE", NOW, NOW)).resolves.toStrictEqual([point]);
		await expect(history.instancePoints("api-1", "MINUTE", NOW, NOW)).resolves.toMatchObject([{ bucketStart: NOW, rssBytes: 100, heapUsedBytes: 50 }]);
		await expect(history.dependencyPoints("POSTGRES", "MINUTE", NOW, NOW)).resolves.toMatchObject([{ bucketStart: NOW, sizeBytes: 9, memoryUsedBytes: null }]);
	});

	it("groups a window's minute points by server, instance (named by its latest row) and dependency", async () => {
		const first = serverPoint(NOW);
		const second = serverPoint(NOW + MINUTE_MS);
		const instanceRow = (at: number, version: string): object => ({ ...instancePoint(at), ...identity, version, bucketStart: BigInt(at), rssBytes: 1n, heapUsedBytes: 1n });
		const dependencyRow = (dependency: string): object => ({ ...dependencyPoint(NOW), dependency, bucketStart: BigInt(NOW), sizeBytes: null, memoryUsedBytes: null });
		const prisma = new RecordingPrisma()
			.answer("opsServerSample.findMany", [serverPointRow("server-1", first), serverPointRow("server-1", second), serverPointRow("server-2", first)])
			.answer("opsInstanceSample.findMany", [instanceRow(NOW, "1.0.0"), instanceRow(NOW + MINUTE_MS, "1.1.0")])
			.answer("opsDependencySample.findMany", [dependencyRow("POSTGRES"), dependencyRow("REDIS")]);
		const history = new PrismaOpsHistoryRepository(prisma.client);

		const servers = await history.serverMinutePointsBetween(NOW, epochMs(NOW + MINUTE_MS));
		const instances = await history.instanceMinutePointsBetween(NOW, epochMs(NOW + MINUTE_MS));
		const dependencies = await history.dependencyMinutePointsBetween(NOW, epochMs(NOW + MINUTE_MS));

		expect(servers).toStrictEqual(
			new Map([
				["server-1", [first, second]],
				["server-2", [first]],
			]),
		);
		expect(instances.get("api-1")).toMatchObject({ identity: { ...identity, version: "1.1.0" }, points: [{ bucketStart: NOW }, { bucketStart: NOW + MINUTE_MS }] });
		expect([...dependencies.keys()]).toStrictEqual(["POSTGRES", "REDIS"]);
	});

	it("reads a server's recent CPU, newest first, and prunes every kind of point before a time", async () => {
		const prisma = new RecordingPrisma().answer("opsServerSample.findMany", [{ cpuPercentAvg: 40 }, { cpuPercentAvg: 35 }]).answer("opsServerSample.deleteMany", { count: 2 });
		const history = new PrismaOpsHistoryRepository(prisma.client);

		await expect(history.recentServerCpu("server-1", 2)).resolves.toStrictEqual([40, 35]);
		await expect(history.prune("MINUTE", NOW)).resolves.toBe(2);
		expect(prisma.callsTo("opsInstanceSample.deleteMany")).toStrictEqual([[{ where: { resolution: "MINUTE", bucketStart: { lt: BigInt(NOW) } } }]]);
	});
});

describe("PrismaOpsAlertRepository", () => {
	it("lists open, resolved or all alerts, and the open ones", async () => {
		const prisma = new RecordingPrisma().answer("opsAlert.findMany", [alertRow(), alertRow({ id: "alert-2", resolvedAt: BigInt(NOW) })]);
		const alerts = new PrismaOpsAlertRepository(prisma.client);

		await alerts.list("OPEN");
		await alerts.list("RESOLVED");
		await expect(alerts.list("ALL")).resolves.toMatchObject([
			{ id: "alert-1", resolvedAt: null },
			{ id: "alert-2", resolvedAt: NOW },
		]);
		await alerts.listOpen();

		expect(prisma.callsTo("opsAlert.findMany").map(([args]) => args)).toMatchObject([
			{ where: { isDeleted: false, resolvedAt: null } },
			{ where: { isDeleted: false, resolvedAt: { not: null } } },
			{ where: { isDeleted: false } },
			{ where: { isDeleted: false, resolvedAt: null } },
		]);
	});

	it("opens (trimming its texts), updates, resolves and marks each notification", async () => {
		const prisma = new RecordingPrisma().answer("opsAlert.create", alertRow()).answer("opsAlert.update", alertRow({ resolvedAt: BigInt(NOW) }));
		const alerts = new PrismaOpsAlertRepository(prisma.client);
		const long = "x".repeat(600);

		await expect(
			alerts.open({ subjectKind: "SERVER", subjectId: long, subjectName: long, rule: "CPU_HIGH", value: 97, threshold: 90, message: long }, NOW),
		).resolves.toMatchObject({ id: "alert-1" });
		await alerts.update("alert-1", { lastValue: 91, peakValue: 97 });
		await expect(alerts.resolve("alert-1", NOW)).resolves.toMatchObject({ resolvedAt: NOW });
		await alerts.markNotified("alert-1", "open", NOW);
		await alerts.markNotified("alert-1", "resolve", NOW);

		expect(prisma.callsTo("opsAlert.create")).toMatchObject([[{ data: { subjectId: "x".repeat(200), subjectName: "x".repeat(200), message: "x".repeat(500) } }]]);
		expect(prisma.callsTo("opsAlert.update").map(([args]) => args)).toMatchObject([
			{ data: { lastValue: 91, peakValue: 97 } },
			{ data: { resolvedAt: BigInt(NOW) } },
			{ data: { openNotifiedAt: BigInt(NOW) } },
			{ data: { resolveNotifiedAt: BigInt(NOW) } },
		]);
	});
});

describe("PrismaOpsSettingsRepository and PrismaOpsAlertRecipientsReader", () => {
	const settingsRow = {
		...OPS_DEFAULT_ALERT_SETTINGS,
		extraRecipients: ["ops@example.com"],
		backupHour: 3,
		backupRetentionDays: 14,
		loadMaxVus: 50,
		loadMaxRps: 100,
		loadMaxMinutes: 10,
		loadMaxSoakMinutes: 60,
	};

	it("reads the one settings row (creating it with the defaults), and updates each part of it", async () => {
		const prisma = new RecordingPrisma().answer("opsSettings.upsert", settingsRow);
		const settings = new PrismaOpsSettingsRepository(prisma.client);

		await expect(settings.get()).resolves.toStrictEqual({
			alerts: { ...OPS_DEFAULT_ALERT_SETTINGS, extraRecipients: ["ops@example.com"] },
			backup: { backupHour: 3, retentionDays: 14 },
			loadTestCaps: { maxVirtualUsers: 50, maxRequestsPerSecond: 100, maxMinutes: 10, maxSoakMinutes: 60 },
		});
		await settings.updateAlerts({ ...OPS_DEFAULT_ALERT_SETTINGS, extraRecipients: ["a@example.com"] });
		await settings.updateBackupSchedule({ backupHour: 4, retentionDays: 30 });
		await settings.updateLoadTestCaps({ maxVirtualUsers: 10, maxRequestsPerSecond: 20, maxMinutes: 5, maxSoakMinutes: 30 });

		expect(prisma.callsTo("opsSettings.upsert")).toHaveLength(4);
		expect(prisma.callsTo("opsSettings.update").map(([args]) => args)).toMatchObject([
			{ where: { key: "default" }, data: { extraRecipients: ["a@example.com"] } },
			{ data: { backupHour: 4, backupRetentionDays: 30 } },
			{ data: { loadMaxVus: 10, loadMaxRps: 20, loadMaxMinutes: 5, loadMaxSoakMinutes: 30 } },
		]);
	});

	it("reads the alert recipients by email", async () => {
		const prisma = new RecordingPrisma().answer("user.findMany", [{ id: USER_ID, email: "ada@example.com" }]);

		await expect(new PrismaOpsAlertRecipientsReader(prisma.client).alertRecipients()).resolves.toStrictEqual([{ userId: USER_ID, email: "ada@example.com" }]);
	});
});

describe("PrismaOpsBackupRepository", () => {
	it("lists backups with their requesters' names (none for a scheduled one, or a requester no longer found)", async () => {
		const prisma = new RecordingPrisma()
			.answer("opsBackup.findMany", [
				backupRow(),
				backupRow({ id: "backup-2", trigger: "SCHEDULED", requestedById: null }),
				backupRow({ id: "backup-3", requestedById: OTHER_USER_ID }),
			])
			.answer("user.findMany", [{ id: USER_ID, fullName: "Ada Ops" }]);

		await expect(new PrismaOpsBackupRepository(prisma.client).list()).resolves.toMatchObject([
			{ id: "backup-1", requestedByName: "Ada Ops", sizeBytes: 4_096, finishedAt: NOW + MINUTE_MS },
			{ id: "backup-2", requestedByName: null },
			{ id: "backup-3", requestedByName: null },
		]);
	});

	it("asks for no names when no backup has a requester", async () => {
		const prisma = new RecordingPrisma().answer("opsBackup.findMany", [backupRow({ requestedById: null, sizeBytes: null, startedAt: null, finishedAt: null })]);

		await expect(new PrismaOpsBackupRepository(prisma.client).list()).resolves.toMatchObject([{ requestedByName: null, sizeBytes: null, startedAt: null }]);
		expect(prisma.operations()).toStrictEqual(["opsBackup.findMany"]);
	});

	it("finds the latest successful, one by id and the active backup (or none)", async () => {
		const prisma = new RecordingPrisma().answer("opsBackup.findFirst", backupRow(), null, backupRow({ status: "RUNNING" })).answer("user.findMany", NAMES);
		const backups = new PrismaOpsBackupRepository(prisma.client);

		await expect(backups.latestSucceeded()).resolves.toMatchObject({ id: "backup-1", requestedByName: "Ada Ops" });
		await expect(backups.find("backup-9")).resolves.toBeNull();
		await expect(backups.findActive()).resolves.toMatchObject({ status: "RUNNING" });
		await expect(new PrismaOpsBackupRepository(new RecordingPrisma().client).latestSucceeded()).resolves.toBeNull();
		await expect(new PrismaOpsBackupRepository(new RecordingPrisma().client).findActive()).resolves.toBeNull();
		await expect(new PrismaOpsBackupRepository(new RecordingPrisma().answer("opsBackup.findFirst", backupRow()).client).find("backup-1")).resolves.toMatchObject({
			id: "backup-1",
		});
	});

	it("reads when the last scheduled backup was queued", async () => {
		const prisma = new RecordingPrisma().answer("opsBackup.findFirst", { createdAt: BigInt(NOW) }, null);
		const backups = new PrismaOpsBackupRepository(prisma.client);

		await expect(backups.lastScheduledAt()).resolves.toBe(NOW);
		await expect(backups.lastScheduledAt()).resolves.toBeNull();
	});

	it("queues, runs (trimming the versions), finishes either way, pins and removes a backup", async () => {
		const prisma = new RecordingPrisma()
			.answer("opsBackup.create", backupRow({ status: "QUEUED" }))
			.answer("opsBackup.update", backupRow({ pinned: true }))
			.answer("user.findMany", NAMES);
		const backups = new PrismaOpsBackupRepository(prisma.client);

		await expect(backups.create({ trigger: "MANUAL", requestedById: USER_ID })).resolves.toMatchObject({ status: "QUEUED", requestedByName: "Ada Ops" });
		await backups.markRunning("backup-1", NOW, { pgDumpVersion: "v".repeat(120), serverVersion: "18.1" });
		await backups.markFinished("backup-1", { status: "SUCCEEDED", at: NOW, sizeBytes: 4_096.4, checksum: "abc", storageContainer: "private", storagePath: "p" });
		await backups.markFinished("backup-1", { status: "FAILED", at: NOW, error: "pg_dump failed" });
		await expect(backups.setPinned("backup-1", true)).resolves.toMatchObject({ pinned: true });
		await backups.remove("backup-1", NOW, null);

		expect(prisma.callsTo("opsBackup.update").map(([args]) => args)).toMatchObject([
			{ data: { status: "RUNNING", pgDumpVersion: "v".repeat(100) } },
			{ data: { status: "SUCCEEDED", sizeBytes: 4_096n, error: null } },
			{ data: { status: "FAILED", error: "pg_dump failed" } },
			{ data: { pinned: true } },
			{ data: { isDeleted: true, deletedBy: null } },
		]);
	});
});

describe("PrismaLoadTestRepository", () => {
	it("lists runs with their requesters (Unknown when no longer found), and asks for no names when there are none", async () => {
		const prisma = new RecordingPrisma()
			.answer("loadTestRun.findMany", [runRow(), runRow({ id: "run-2", requestedById: OTHER_USER_ID, scenario: null, target: "MIX", mixWeights: { "sign-in": 3 } })])
			.answer("user.findMany", [{ id: USER_ID, fullName: "Ada Ops" }]);

		await expect(new PrismaLoadTestRepository(prisma.client).list()).resolves.toMatchObject([
			{ id: "run-1", requestedByName: "Ada Ops", scenario: "sign-in", mixWeights: null },
			{ id: "run-2", requestedByName: "Unknown", scenario: null, mixWeights: { "sign-in": 3 } },
		]);
		const empty = new RecordingPrisma();
		await expect(new PrismaLoadTestRepository(empty.client).list()).resolves.toStrictEqual([]);
		expect(empty.operations()).toStrictEqual(["loadTestRun.findMany"]);
	});

	it("finds one run and the active run (or none)", async () => {
		const prisma = new RecordingPrisma().answer("loadTestRun.findFirst", runRow(), null).answer("user.findMany", NAMES);
		const runs = new PrismaLoadTestRepository(prisma.client);

		await expect(runs.find("run-1")).resolves.toMatchObject({ id: "run-1", requestedByName: "Ada Ops" });
		await expect(runs.findActive()).resolves.toBeNull();
		await expect(new PrismaLoadTestRepository(new RecordingPrisma().client).find("run-1")).resolves.toBeNull();
		await expect(new PrismaLoadTestRepository(new RecordingPrisma().answer("loadTestRun.findFirst", runRow()).client).findActive()).resolves.toMatchObject({
			requestedByName: "Unknown",
		});
	});

	it("creates a run (with or without a mix), starts it, and asks it to abort", async () => {
		const prisma = new RecordingPrisma()
			.answer("loadTestRun.create", runRow())
			.answer("loadTestRun.update", runRow({ abortRequestedAt: BigInt(NOW), abortReason: "r".repeat(300) }))
			.answer("user.findMany", NAMES);
		const runs = new PrismaLoadTestRepository(prisma.client);
		const run: NewLoadTestRun = {
			name: "Sign-in smoke",
			target: "SCENARIO",
			scenario: "sign-in",
			endpoint: null,
			mixWeights: null,
			shape: "CONSTANT",
			virtualUsers: 5,
			requestsPerSecond: 10,
			durationSeconds: 30,
			thresholdP95Ms: 500,
			thresholdErrorPercent: 1,
			requestedById: USER_ID,
		};

		await expect(runs.create(run)).resolves.toMatchObject({ status: "QUEUED" });
		await runs.create({ ...run, target: "MIX", scenario: null, mixWeights: { "sign-in": 2 } });
		await runs.markRunning("run-1", NOW);
		await expect(runs.requestAbort("run-1", "r".repeat(400), NOW)).resolves.toMatchObject({ abortRequestedAt: NOW });

		expect(prisma.callsTo("loadTestRun.create").map(([args]) => args)).toMatchObject([{ data: { scenario: "sign-in" } }, { data: { mixWeights: { "sign-in": 2 } } }]);
		expect(prisma.callsTo("loadTestRun.update")).toMatchObject([[{ data: { abortReason: "r".repeat(300) } }]]);
	});

	it("records each second and step of progress, and reads them back", async () => {
		const prisma = new RecordingPrisma()
			.answer("loadTestPoint.findMany", [{ second: 1, at: BigInt(NOW), virtualUsers: 5, requests: 10, failures: 0, p50Ms: 20, p95Ms: 80, p99Ms: 90 }])
			.answer("loadTestStepStat.findMany", [{ step: "sign-in", requests: 10, failures: 1, p50Ms: 20, p95Ms: 80, p99Ms: 90 }]);
		const runs = new PrismaLoadTestRepository(prisma.client);
		const point = { second: 1, at: NOW, virtualUsers: 5, requests: 10, failures: 0, p50Ms: 20, p95Ms: 80, p99Ms: 90 };
		const step = { step: "sign-in", requests: 10, failures: 1, p50Ms: 20, p95Ms: 80, p99Ms: 90 };

		await runs.recordProgress("run-1", [point], [step]);

		expect(prisma.callsTo("loadTestPoint.upsert")).toMatchObject([[{ where: { runId_second: { runId: "run-1", second: 1 } }, update: { at: BigInt(NOW) } }]]);
		expect(prisma.callsTo("loadTestStepStat.upsert")).toMatchObject([[{ where: { runId_step: { runId: "run-1", step: "sign-in" } } }]]);
		await expect(runs.points("run-1")).resolves.toStrictEqual([point]);
		await expect(runs.steps("run-1")).resolves.toStrictEqual([step]);
	});

	it("ends a run still queued or running, keeping its abort reason and error trimmed (or none)", async () => {
		const prisma = new RecordingPrisma();
		const runs = new PrismaLoadTestRepository(prisma.client);
		const totals = { requests: 10, failures: 1, p50Ms: 20, p95Ms: 80, p99Ms: 90, peakRps: 5 };

		await runs.finish("run-1", { status: "PASSED", at: NOW, abortReason: null, error: null, totals });
		await runs.finish("run-1", { status: "ABORTED", at: NOW, abortReason: "a".repeat(400), error: "e".repeat(5_000), totals });

		const [passed, aborted] = prisma.callsTo("loadTestRun.updateMany").map(([args]) => args);
		expect(passed).toMatchObject({ where: { id: "run-1", status: { in: ["QUEUED", "RUNNING"] } }, data: { status: "PASSED", error: null, totalRequests: 10 } });
		expect(passed).not.toHaveProperty("data.abortReason");
		expect(aborted).toMatchObject({ data: { status: "ABORTED", abortReason: "a".repeat(300) } });
	});
});

describe("PrismaOpsRestoreDrillRepository", () => {
	it("records a drill and reads the recent ones", async () => {
		const row = {
			id: "drill-1",
			backupId: "backup-1",
			startedAt: BigInt(NOW),
			finishedAt: BigInt(NOW + MINUTE_MS),
			outcome: "PASSED",
			tablesChecked: 40,
			rowsRestored: 1_000n,
			failures: [],
			migration: "20261201000000_latest",
		};
		const prisma = new RecordingPrisma().answer("opsRestoreDrill.create", row).answer("opsRestoreDrill.findMany", [row]);
		const drills = new PrismaOpsRestoreDrillRepository(prisma.client);
		const record = {
			id: "drill-1",
			backupId: "backup-1",
			startedAt: NOW,
			finishedAt: NOW + MINUTE_MS,
			outcome: "PASSED",
			tablesChecked: 40,
			rowsRestored: 1_000,
			failures: [],
			migration: "20261201000000_latest",
		};

		await expect(
			drills.record({
				backupId: "backup-1",
				startedAt: NOW,
				finishedAt: epochMs(NOW + MINUTE_MS),
				outcome: "PASSED",
				tablesChecked: 40,
				rowsRestored: 1_000,
				failures: [],
				migration: "20261201000000_latest",
			}),
		).resolves.toStrictEqual(record);
		await expect(drills.recent(5)).resolves.toStrictEqual([record]);
		expect(prisma.callsTo("opsRestoreDrill.create")).toMatchObject([[{ data: { rowsRestored: 1_000n } }]]);
	});
});

describe("PrismaStatusIncidentRepository", () => {
	it("names who opened and who posted on staff reads, and no one on the public page", async () => {
		const prisma = new RecordingPrisma()
			.answer("statusIncident.findMany", [incidentRow({ resolvedAt: BigInt(NOW), state: "RESOLVED" })])
			.answer("user.findMany", [{ id: USER_ID, fullName: "Ada Ops" }]);

		await expect(new PrismaStatusIncidentRepository(prisma.client, "staff").list(10)).resolves.toMatchObject([
			{ id: "incident-1", resolvedAt: NOW, openedByName: "Ada Ops", components: ["api"], updates: [{ postedByName: null, postedAt: NOW }] },
		]);
		await expect(new PrismaStatusIncidentRepository(prisma.client, "public").forPublicPage(NOW)).resolves.toMatchObject([{ openedByName: null }]);
		expect(prisma.callsTo("user.findMany")).toHaveLength(1);
	});

	it("asks for no names when a staff read finds nothing", async () => {
		const prisma = new RecordingPrisma();

		await expect(new PrismaStatusIncidentRepository(prisma.client, "staff").list(10)).resolves.toStrictEqual([]);
		expect(prisma.operations()).toStrictEqual(["statusIncident.findMany"]);
	});

	it("finds an incident by id (or none), and opens one with its first update", async () => {
		const prisma = new RecordingPrisma().answer("statusIncident.findFirst", null, incidentRow()).answer("statusIncident.create", incidentRow()).answer("user.findMany", NAMES);
		const incidents = new PrismaStatusIncidentRepository(prisma.client, "staff");

		await expect(incidents.find("incident-9")).resolves.toBeNull();
		await expect(incidents.find("incident-1")).resolves.toMatchObject({ openedByName: "Ada Ops", updates: [{ postedByName: "Grace Ops" }] });
		await expect(incidents.open({ title: "API slow", impact: "MINOR", components: ["api"], message: "Looking into it", openedById: USER_ID, at: NOW })).resolves.toMatchObject(
			{ id: "incident-1", state: "INVESTIGATING" },
		);
		expect(prisma.callsTo("statusIncident.create")).toMatchObject([
			[{ data: { state: "INVESTIGATING", components: ["api"], updates: { create: { message: "Looking into it" } } } }],
		]);
	});

	it("posts an update only to an unresolved incident, resolving it when the update says so", async () => {
		const prisma = new RecordingPrisma()
			.answer("statusIncident.updateMany", { count: 0 }, { count: 1 })
			.answer("statusIncident.findFirst", incidentRow({ state: "RESOLVED" }));
		const incidents = new PrismaStatusIncidentRepository(prisma.client, "public");

		await expect(incidents.postUpdate("incident-1", { state: "MONITORING", message: "Fix deployed", postedById: USER_ID, at: NOW })).resolves.toBeNull();
		await expect(incidents.postUpdate("incident-1", { state: "RESOLVED", message: "All clear", postedById: USER_ID, at: NOW })).resolves.toMatchObject({ state: "RESOLVED" });

		expect(prisma.callsTo("statusIncident.updateMany").map(([args]) => args)).toMatchObject([
			{ where: { id: "incident-1", resolvedAt: null }, data: { state: "MONITORING", resolvedAt: null } },
			{ data: { state: "RESOLVED", resolvedAt: BigInt(NOW) } },
		]);
		expect(prisma.callsTo("statusIncidentUpdate.create")).toMatchObject([[{ data: { incidentId: "incident-1", message: "All clear" } }]]);
	});
});

describe("the operations scopes and read ports", () => {
	it("builds the read scope, and the unit of work's scope with the load-test tenant and notifications' ports on the same transaction", () => {
		const prisma = new RecordingPrisma();
		const notifications: NotificationsTransactionalPorts = {
			emailRequests: { request: () => Promise.reject(NOT_USED) },
			notifications: { notify: () => Promise.reject(NOT_USED) },
			legacyInbox: { import: () => Promise.reject(NOT_USED) },
		};

		const read = createOperationsReadScope(prisma.client);
		const scope = new OperationsScopeFactory({ create: (): NotificationsTransactionalPorts => notifications }).create(prisma.client, new TransactionalEventCollector());

		expect(read.servers).toBeInstanceOf(PrismaOpsServerRepository);
		expect(read.statusIncidents).toBeInstanceOf(PrismaStatusIncidentRepository);
		expect(scope.loadTestTenant).toBeInstanceOf(PrismaLoadTestTenant);
		expect(scope.purge).toBe(scope.loadTestTenant);
		expect(scope.emails).toBe(notifications.emailRequests);
		expect(scope.notifications).toBe(notifications.notifications);
	});

	it("reads the console and the public status page as their named system operations", async () => {
		const prisma = new RecordingPrisma().answer("opsServer.findMany", [serverRow()]).answer("statusIncident.findMany", [incidentRow()]);
		const executor = new PrismaReadExecutor(prisma.transactions(), USER_OWNED_DATA_SCOPE);

		await expect(new PrismaOperationsReads(executor).read(actor, (scope) => scope.servers.list())).resolves.toMatchObject([{ id: "server-1" }]);
		await expect(
			new PrismaPublicStatusReads(executor).incidents(systemActor(STATUS_PUBLIC_READ_OPERATION, "job", null, "Read the status page", null), NOW),
		).resolves.toMatchObject([{ id: "incident-1", openedByName: null }]);
	});
});
