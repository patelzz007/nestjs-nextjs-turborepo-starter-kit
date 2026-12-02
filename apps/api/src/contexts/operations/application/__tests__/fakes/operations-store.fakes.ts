// An in-memory operations store: every repository of `OperationsScope` behaving like the Prisma one, each
// recording what was written, behind one unit of work that is also the read port. For the handler and
// service tests that touch backups, load tests, alerts, the history and the status page together.

import {
	epochMs,
	type EmailSendResult,
	type EpochMs,
	type LoadTestPoint,
	type LoadTestPurgeResult,
	type LoadTestStepStat,
	type OpsAlert,
	type OpsAlertStatusFilter,
	type OpsDependency,
	type OpsDependencyPoint,
	type OpsInstanceLive,
	type OpsInstancePoint,
	type OpsResolution,
	type OpsServerLive,
	type OpsServerPoint,
} from "@workspace/shared";

import type { ActorContext } from "../../../../../platform/application/actor-context";
import type { SystemOperationName } from "../../../../../platform/application/system-operation-names";
import type { UnitOfWork } from "../../../../../platform/application/unit-of-work.port";
import type {
	BaseEmailProps,
	BaseEmailTemplate,
	EmailRequestTransactionalPort,
	NotifyRequest,
	NotifyResult,
	NotifyTransactionalPort,
} from "../../../../notifications/public-api";
import type { Breach } from "../../../domain/policies/alert-rules.policy";
import type { OperationsReadScope, OperationsScope } from "../../operations-scope";
import type { LoadTestProvisioningPort, LoadTestProvisionRequest, LoadTestPurgePort, ProvisionedLoadTestTenant } from "../../ports/load-test-tenant.port";
import type { OperationsReads } from "../../ports/operations-reads.port";
import type {
	InstanceIdentity,
	LoadTestRepository,
	LoadTestRunOutcome,
	LoadTestRunRecord,
	NewLoadTestRun,
	NewOpsRestoreDrill,
	OpsAlertRecipient,
	OpsAlertRecipientsReader,
	OpsAlertRepository,
	OpsBackupOutcome,
	OpsBackupRecord,
	OpsBackupRepository,
	OpsHistoryRepository,
	OpsRestoreDrillRecord,
	OpsRestoreDrillRepository,
} from "../../ports/operations-repositories.port";
import type { NewStatusIncident, NewStatusIncidentUpdate, StatusIncidentRecord, StatusIncidentRepository } from "../../ports/status-incident.repository.port";
import { FakeServerRepository, FakeSettingsRepository } from "./operations.fakes";

/** A stored backup, overridable per test. */
export function backupRecord(overrides: Partial<OpsBackupRecord> = {}): OpsBackupRecord {
	return {
		id: "019a0000-0000-7000-8000-00000000b001",
		status: "SUCCEEDED",
		trigger: "MANUAL",
		requestedByName: "Operator",
		createdAt: epochMs(Date.UTC(2026, 10, 1, 2, 0)),
		startedAt: epochMs(Date.UTC(2026, 10, 1, 2, 0)),
		finishedAt: epochMs(Date.UTC(2026, 10, 1, 2, 5)),
		sizeBytes: 4_096,
		checksum: "c".repeat(64),
		pgDumpVersion: "18.6",
		serverVersion: "18.6",
		pinned: false,
		error: null,
		storageContainer: "backups",
		storagePath: "backups/2026/11/backup.dump",
		...overrides,
	};
}

/** A stored load-test run, overridable per test. */
export function loadTestRunRecord(overrides: Partial<LoadTestRunRecord> = {}): LoadTestRunRecord {
	return {
		id: "019a0000-0000-7000-8000-00000000c001",
		name: "Browse rewards",
		target: "SCENARIO",
		scenario: null,
		endpoint: null,
		mixWeights: null,
		shape: "CONSTANT",
		virtualUsers: 10,
		requestsPerSecond: 20,
		durationSeconds: 60,
		thresholdP95Ms: 500,
		thresholdErrorPercent: 1,
		status: "RUNNING",
		requestedByName: "Operator",
		requestedById: "019a0000-0000-7000-8000-000000000004",
		createdAt: epochMs(Date.UTC(2026, 10, 1, 2, 0)),
		startedAt: epochMs(Date.UTC(2026, 10, 1, 2, 1)),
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

/** A server's live sample, overridable per test: 1 GiB of 4 GiB memory used, one disk half full. */
export function serverLiveSample(overrides: Partial<OpsServerLive> = {}): OpsServerLive {
	return {
		sampledAt: epochMs(Date.UTC(2026, 10, 1, 2, 0)),
		cpuPercent: 10,
		perCorePercent: [10, 10],
		stealPercent: null,
		iowaitPercent: null,
		load1: 0.5,
		load5: 0.5,
		load15: 0.5,
		memoryUsedBytes: 1_073_741_824,
		memoryTotalBytes: 4_294_967_296,
		swapUsedBytes: 0,
		swapTotalBytes: 0,
		disks: [{ mount: "/", usedBytes: 50, totalBytes: 100, inodesPercent: null }],
		diskReadBytesPerSec: 0,
		diskWriteBytesPerSec: 0,
		diskReadIops: null,
		diskWriteIops: null,
		netRxBytesPerSec: 0,
		netTxBytesPerSec: 0,
		tcpConnections: 3,
		openFiles: null,
		processCount: 40,
		topProcesses: [],
		...overrides,
	};
}

/** An instance's heartbeat, overridable per test. */
export function instanceLive(overrides: Partial<OpsInstanceLive> = {}): OpsInstanceLive {
	return {
		instanceId: "api-host:100:1",
		service: "api",
		hostname: "api-host",
		pid: 100,
		version: "1.0.0",
		startedAt: epochMs(Date.UTC(2026, 10, 1, 1, 0)),
		sampledAt: epochMs(Date.UTC(2026, 10, 1, 2, 0)),
		cpuPercent: 5,
		rssBytes: 100_000_000,
		heapUsedBytes: 50_000_000,
		heapTotalBytes: 80_000_000,
		eventLoopLagP99Ms: 2,
		gcPauseMs: 1,
		activeHandles: 10,
		dbPoolInUse: null,
		dbPoolWaiting: null,
		requestsPerMinute: 0,
		serverErrorsPerMinute: 0,
		clientErrorsPerMinute: 0,
		latencyP50Ms: null,
		latencyP95Ms: null,
		latencyP99Ms: null,
		slowestEndpoints: [],
		...overrides,
	};
}

/** A server's minute of history, overridable per test. */
export function serverPoint(bucketStart: number, overrides: Partial<OpsServerPoint> = {}): OpsServerPoint {
	return {
		bucketStart: epochMs(bucketStart),
		cpuPercentAvg: 40,
		cpuPercentMax: 60,
		stealPercentAvg: null,
		iowaitPercentAvg: null,
		load1Avg: 1,
		memoryUsedBytes: 1_000,
		memoryTotalBytes: 4_000,
		memoryPercentMax: 25,
		swapUsedBytes: 0,
		diskUsedBytes: 50,
		diskTotalBytes: 100,
		diskPercentMax: 50,
		inodesPercentMax: null,
		diskReadBytesPerSec: 0,
		diskWriteBytesPerSec: 0,
		netRxBytesPerSec: 0,
		netTxBytesPerSec: 0,
		tcpConnections: 1,
		processCount: 10,
		...overrides,
	};
}

/** An instance's minute of history, overridable per test. */
export function instancePoint(bucketStart: number, overrides: Partial<OpsInstancePoint> = {}): OpsInstancePoint {
	return {
		bucketStart: epochMs(bucketStart),
		cpuPercentAvg: 5,
		cpuPercentMax: 9,
		rssBytes: 100,
		heapUsedBytes: 50,
		eventLoopLagP99Ms: 2,
		gcPauseMs: 1,
		requestCount: 10,
		serverErrorCount: 0,
		clientErrorCount: 1,
		latencyP50Ms: 10,
		latencyP95Ms: 30,
		latencyP99Ms: 50,
		...overrides,
	};
}

/** A dependency's minute of history, overridable per test. */
export function dependencyPoint(bucketStart: number, overrides: Partial<OpsDependencyPoint> = {}): OpsDependencyPoint {
	return {
		bucketStart: epochMs(bucketStart),
		upPercent: 100,
		latencyMsAvg: 3,
		connectionsUsed: 4,
		sizeBytes: null,
		memoryUsedBytes: null,
		backlog: null,
		failed: null,
		...overrides,
	};
}

/** One second of a load test, overridable per test. */
export function loadTestPoint(second: number, overrides: Partial<LoadTestPoint> = {}): LoadTestPoint {
	return { second, at: epochMs(Date.UTC(2026, 10, 1, 2, 1) + second * 1_000), virtualUsers: 10, requests: 100, failures: 0, p50Ms: 20, p95Ms: 80, p99Ms: 120, ...overrides };
}

/** An alert, overridable per test. */
export function alertRecord(overrides: Partial<OpsAlert> = {}): OpsAlert {
	return {
		id: "019a0000-0000-7000-8000-00000000a001",
		subjectKind: "DEPENDENCY",
		subjectId: "REDIS",
		subjectName: "REDIS",
		rule: "DEPENDENCY_DOWN",
		openedAt: epochMs(Date.UTC(2026, 10, 1, 2, 0)),
		resolvedAt: null,
		thresholdValue: null,
		peakValue: null,
		lastValue: null,
		message: "REDIS is down",
		...overrides,
	};
}

export class MemoryBackups implements OpsBackupRepository {
	public readonly rows = new Map<string, OpsBackupRecord>();
	public readonly running: { readonly backupId: string; readonly at: EpochMs; readonly pgDumpVersion: string }[] = [];
	public readonly finished: { readonly backupId: string; readonly outcome: OpsBackupOutcome }[] = [];
	public readonly removed: { readonly backupId: string; readonly actorUserId: string | null }[] = [];
	public lastScheduled: EpochMs | null = null;
	private sequence = 0;

	public seed(record: OpsBackupRecord): void {
		this.rows.set(record.id, record);
	}

	public list(): Promise<readonly OpsBackupRecord[]> {
		return Promise.resolve([...this.rows.values()]);
	}

	public latestSucceeded(): Promise<OpsBackupRecord | null> {
		return Promise.resolve([...this.rows.values()].findLast((row) => row.status === "SUCCEEDED") ?? null);
	}

	public find(backupId: string): Promise<OpsBackupRecord | null> {
		return Promise.resolve(this.rows.get(backupId) ?? null);
	}

	public findActive(): Promise<OpsBackupRecord | null> {
		return Promise.resolve([...this.rows.values()].find((row) => row.status === "QUEUED" || row.status === "RUNNING") ?? null);
	}

	public lastScheduledAt(): Promise<EpochMs | null> {
		return Promise.resolve(this.lastScheduled);
	}

	public create(backup: { readonly trigger: OpsBackupRecord["trigger"]; readonly requestedById: string | null }): Promise<OpsBackupRecord> {
		this.sequence += 1;
		const record = backupRecord({
			id: `019a0000-0000-7000-8000-${String(this.sequence).padStart(12, "0")}`,
			status: "QUEUED",
			trigger: backup.trigger,
			requestedByName: backup.requestedById === null ? null : "Operator",
			startedAt: null,
			finishedAt: null,
			sizeBytes: null,
			checksum: null,
			pgDumpVersion: null,
			serverVersion: null,
			storageContainer: null,
			storagePath: null,
		});
		this.seed(record);
		return Promise.resolve(record);
	}

	public markRunning(backupId: string, now: EpochMs, versions: { readonly pgDumpVersion: string; readonly serverVersion: string }): Promise<void> {
		this.running.push({ backupId, at: now, pgDumpVersion: versions.pgDumpVersion });
		return Promise.resolve();
	}

	public markFinished(backupId: string, outcome: OpsBackupOutcome): Promise<void> {
		this.finished.push({ backupId, outcome });
		return Promise.resolve();
	}

	public setPinned(backupId: string, pinned: boolean): Promise<OpsBackupRecord> {
		const record = { ...backupRecord({ id: backupId }), ...this.rows.get(backupId), pinned };
		this.seed(record);
		return Promise.resolve(record);
	}

	public remove(backupId: string, _now: EpochMs, actorUserId: string | null): Promise<void> {
		this.rows.delete(backupId);
		this.removed.push({ backupId, actorUserId });
		return Promise.resolve();
	}
}

export class MemoryLoadTests implements LoadTestRepository {
	public readonly rows = new Map<string, LoadTestRunRecord>();
	public readonly pointsByRun = new Map<string, readonly LoadTestPoint[]>();
	public readonly stepsByRun = new Map<string, readonly LoadTestStepStat[]>();
	public readonly progress: { readonly runId: string; readonly seconds: number; readonly steps: number }[] = [];
	public readonly started: string[] = [];
	public readonly aborts: { readonly runId: string; readonly reason: string }[] = [];
	public readonly finished: { readonly runId: string; readonly outcome: LoadTestRunOutcome }[] = [];

	public seed(record: LoadTestRunRecord): void {
		this.rows.set(record.id, record);
	}

	public list(): Promise<readonly LoadTestRunRecord[]> {
		return Promise.resolve([...this.rows.values()]);
	}

	public find(runId: string): Promise<LoadTestRunRecord | null> {
		return Promise.resolve(this.rows.get(runId) ?? null);
	}

	public findActive(): Promise<LoadTestRunRecord | null> {
		return Promise.resolve([...this.rows.values()].find((row) => row.status === "QUEUED" || row.status === "RUNNING") ?? null);
	}

	public create(run: NewLoadTestRun): Promise<LoadTestRunRecord> {
		const record = loadTestRunRecord({ ...run, status: "QUEUED", startedAt: null });
		this.seed(record);
		return Promise.resolve(record);
	}

	public markRunning(runId: string): Promise<void> {
		this.started.push(runId);
		return Promise.resolve();
	}

	public requestAbort(runId: string, reason: string, now: EpochMs): Promise<LoadTestRunRecord> {
		this.aborts.push({ runId, reason });
		const record = { ...loadTestRunRecord({ id: runId }), ...this.rows.get(runId), abortReason: reason, abortRequestedAt: now };
		this.seed(record);
		return Promise.resolve(record);
	}

	public recordProgress(runId: string, points: readonly LoadTestPoint[], steps: readonly LoadTestStepStat[]): Promise<void> {
		this.progress.push({ runId, seconds: points.length, steps: steps.length });
		return Promise.resolve();
	}

	public finish(runId: string, outcome: LoadTestRunOutcome): Promise<void> {
		this.finished.push({ runId, outcome });
		const row = this.rows.get(runId);
		if (row !== undefined) {
			this.seed({ ...row, status: outcome.status, finishedAt: outcome.at, abortReason: outcome.abortReason });
		}
		return Promise.resolve();
	}

	public points(runId: string): Promise<readonly LoadTestPoint[]> {
		return Promise.resolve(this.pointsByRun.get(runId) ?? []);
	}

	public steps(runId: string): Promise<readonly LoadTestStepStat[]> {
		return Promise.resolve(this.stepsByRun.get(runId) ?? []);
	}
}

export class MemoryAlerts implements OpsAlertRepository {
	public readonly rows: OpsAlert[] = [];
	public readonly updates: { readonly alertId: string; readonly lastValue: number | null; readonly peakValue: number | null }[] = [];
	public readonly notified: string[] = [];
	public readonly listed: OpsAlertStatusFilter[] = [];
	private sequence = 0;

	public list(status: OpsAlertStatusFilter): Promise<readonly OpsAlert[]> {
		this.listed.push(status);
		return Promise.resolve([...this.rows]);
	}

	public listOpen(): Promise<readonly OpsAlert[]> {
		return Promise.resolve(this.rows.filter((alert) => alert.resolvedAt === null));
	}

	public open(breach: Breach, now: EpochMs): Promise<OpsAlert> {
		this.sequence += 1;
		const alert = alertRecord({
			id: `019a0000-0000-7000-8000-${String(this.sequence).padStart(12, "0")}`,
			subjectKind: breach.subjectKind,
			subjectId: breach.subjectId,
			subjectName: breach.subjectName,
			rule: breach.rule,
			openedAt: now,
			thresholdValue: breach.threshold,
			peakValue: breach.value,
			lastValue: breach.value,
			message: breach.message,
		});
		this.rows.push(alert);
		return Promise.resolve(alert);
	}

	public update(alertId: string, values: { readonly lastValue: number | null; readonly peakValue: number | null }): Promise<void> {
		this.updates.push({ alertId, lastValue: values.lastValue, peakValue: values.peakValue });
		return Promise.resolve();
	}

	public resolve(alertId: string, now: EpochMs): Promise<OpsAlert> {
		const alert = { ...alertRecord({ id: alertId }), ...this.rows.find((row) => row.id === alertId), resolvedAt: now };
		return Promise.resolve(alert);
	}

	public markNotified(alertId: string, kind: "open" | "resolve"): Promise<void> {
		this.notified.push(`${alertId} ${kind}`);
		return Promise.resolve();
	}
}

/** The history: minute rows to roll up are seeded per test; every write and prune is recorded. */
export class MemoryHistory implements OpsHistoryRepository {
	public readonly serverMinutes = new Map<string, readonly OpsServerPoint[]>();
	public readonly instanceMinutes = new Map<string, { readonly identity: InstanceIdentity; readonly points: readonly OpsInstancePoint[] }>();
	public readonly dependencyMinutes = new Map<OpsDependency, readonly OpsDependencyPoint[]>();
	public readonly recentCpu = new Map<string, readonly number[]>();
	public serverPointList: readonly OpsServerPoint[] = [];
	public instancePointList: readonly OpsInstancePoint[] = [];
	public dependencyPointList: readonly OpsDependencyPoint[] = [];
	public readonly writes: string[] = [];
	public readonly dependencyWrites: { readonly dependency: OpsDependency; readonly point: OpsDependencyPoint }[] = [];
	public readonly instanceWrites: { readonly identity: InstanceIdentity; readonly point: OpsInstancePoint }[] = [];
	public readonly prunes: { readonly resolution: OpsResolution; readonly before: EpochMs }[] = [];
	public prunedPerCall = 0;

	public putServerPoint(serverId: string, resolution: OpsResolution): Promise<void> {
		this.writes.push(`server ${serverId} ${resolution}`);
		return Promise.resolve();
	}

	public putInstancePoint(identity: InstanceIdentity, resolution: OpsResolution, point: OpsInstancePoint): Promise<void> {
		this.writes.push(`instance ${identity.instanceId} ${resolution}`);
		this.instanceWrites.push({ identity, point });
		return Promise.resolve();
	}

	public putDependencyPoint(dependency: OpsDependency, resolution: OpsResolution, point: OpsDependencyPoint): Promise<void> {
		this.writes.push(`dependency ${dependency} ${resolution}`);
		this.dependencyWrites.push({ dependency, point });
		return Promise.resolve();
	}

	public serverPoints(): Promise<readonly OpsServerPoint[]> {
		return Promise.resolve(this.serverPointList);
	}

	public instancePoints(): Promise<readonly OpsInstancePoint[]> {
		return Promise.resolve(this.instancePointList);
	}

	public dependencyPoints(): Promise<readonly OpsDependencyPoint[]> {
		return Promise.resolve(this.dependencyPointList);
	}

	public serverMinutePointsBetween(): Promise<ReadonlyMap<string, readonly OpsServerPoint[]>> {
		return Promise.resolve(this.serverMinutes);
	}

	public instanceMinutePointsBetween(): Promise<ReadonlyMap<string, { readonly identity: InstanceIdentity; readonly points: readonly OpsInstancePoint[] }>> {
		return Promise.resolve(this.instanceMinutes);
	}

	public dependencyMinutePointsBetween(): Promise<ReadonlyMap<OpsDependency, readonly OpsDependencyPoint[]>> {
		return Promise.resolve(this.dependencyMinutes);
	}

	public recentServerCpu(serverId: string): Promise<readonly number[]> {
		return Promise.resolve(this.recentCpu.get(serverId) ?? []);
	}

	public prune(resolution: OpsResolution, before: EpochMs): Promise<number> {
		this.prunes.push({ resolution, before });
		return Promise.resolve(this.prunedPerCall);
	}
}

export class MemoryRestoreDrills implements OpsRestoreDrillRepository {
	public readonly rows: OpsRestoreDrillRecord[] = [];

	public record(drill: NewOpsRestoreDrill): Promise<OpsRestoreDrillRecord> {
		const record = { id: `drill-${String(this.rows.length + 1)}`, ...drill };
		this.rows.push(record);
		return Promise.resolve(record);
	}

	public recent(limit: number): Promise<readonly OpsRestoreDrillRecord[]> {
		return Promise.resolve(this.rows.slice(0, limit));
	}
}

/** Incidents: `postUpdate` moves only an unresolved incident, as the conditional write does. */
export class MemoryStatusIncidents implements StatusIncidentRepository {
	public readonly rows = new Map<string, StatusIncidentRecord>();

	public forPublicPage(): Promise<readonly StatusIncidentRecord[]> {
		return Promise.resolve([...this.rows.values()]);
	}

	public list(limit: number): Promise<readonly StatusIncidentRecord[]> {
		return Promise.resolve([...this.rows.values()].slice(0, limit));
	}

	public find(id: string): Promise<StatusIncidentRecord | null> {
		return Promise.resolve(this.rows.get(id) ?? null);
	}

	public open(incident: NewStatusIncident): Promise<StatusIncidentRecord> {
		const id = `019a0000-0000-7000-8000-${String(this.rows.size + 1).padStart(12, "0")}`;
		const record: StatusIncidentRecord = {
			id,
			title: incident.title,
			impact: incident.impact,
			state: "INVESTIGATING",
			components: incident.components,
			startedAt: incident.at,
			resolvedAt: null,
			openedById: incident.openedById,
			openedByName: "Operator",
			updates: [{ id: `${id}-u1`, state: "INVESTIGATING", message: incident.message, postedById: incident.openedById, postedByName: "Operator", postedAt: incident.at }],
		};
		this.rows.set(id, record);
		return Promise.resolve(record);
	}

	public postUpdate(id: string, update: NewStatusIncidentUpdate): Promise<StatusIncidentRecord | null> {
		const incident = this.rows.get(id);
		if (incident === undefined || incident.resolvedAt !== null) {
			return Promise.resolve(null);
		}
		const posted: StatusIncidentRecord = {
			...incident,
			state: update.state,
			resolvedAt: update.state === "RESOLVED" ? update.at : null,
			updates: [
				{
					id: `${id}-u${String(incident.updates.length + 1)}`,
					state: update.state,
					message: update.message,
					postedById: update.postedById,
					postedByName: "Operator",
					postedAt: update.at,
				},
				...incident.updates,
			],
		};
		this.rows.set(id, posted);
		return Promise.resolve(posted);
	}
}

export class MemoryLoadTestTenant implements LoadTestProvisioningPort {
	public readonly provisioned: LoadTestProvisionRequest[] = [];
	public userCount = 0;

	public ensureTenant(): Promise<string> {
		return Promise.resolve("019a0000-0000-7000-8000-000000000001");
	}

	public provision(input: LoadTestProvisionRequest): Promise<ProvisionedLoadTestTenant> {
		this.provisioned.push(input);
		return Promise.resolve({ tenantId: "019a0000-0000-7000-8000-000000000001", tenantSlug: "load-test", customerEmails: [], customerPhones: [], staffEmails: [] });
	}

	public loadTestUserCount(): Promise<number> {
		return Promise.resolve(this.userCount);
	}
}

export class MemoryRecipients implements OpsAlertRecipientsReader {
	public people: readonly OpsAlertRecipient[] = [];

	public alertRecipients(): Promise<readonly OpsAlertRecipient[]> {
		return Promise.resolve(this.people);
	}
}

/** Records each notification's retry key (one per person and change). */
export class RecordingNotifications implements NotifyTransactionalPort {
	public readonly dedupeKeys: string[] = [];

	public notify<TPayload>(request: NotifyRequest<TPayload>): Promise<NotifyResult> {
		this.dedupeKeys.push(request.dedupeKey);
		return Promise.resolve({ duplicate: false, notificationId: `notification-${String(this.dedupeKeys.length)}` });
	}
}

/** Records each requested email's template and address. */
export class RecordingEmails implements EmailRequestTransactionalPort {
	public readonly sent: string[] = [];

	public request<TProps extends BaseEmailProps>(template: BaseEmailTemplate<TProps>): Promise<EmailSendResult> {
		this.sent.push(`${template.key} ${template.props.to}`);
		return Promise.resolve({ ok: true, id: `email-${String(this.sent.length)}`, mode: "queued" });
	}
}

export class RecordingPurge implements LoadTestPurgePort {
	public purges = 0;

	public purge(): Promise<LoadTestPurgeResult> {
		this.purges += 1;
		return Promise.resolve({ deletedRows: 3, tables: [{ table: "Claim", rows: 3 }] });
	}
}

/** Every repository in memory, one unit of work over them that is also the console's read port. */
export class OperationsStore implements UnitOfWork<OperationsScope>, OperationsReads {
	public readonly servers = new FakeServerRepository();
	public readonly settings = new FakeSettingsRepository();
	public readonly history = new MemoryHistory();
	public readonly alerts = new MemoryAlerts();
	public readonly backups = new MemoryBackups();
	public readonly restoreDrills = new MemoryRestoreDrills();
	public readonly statusIncidents = new MemoryStatusIncidents();
	public readonly loadTests: MemoryLoadTests;
	public readonly loadTestTenant = new MemoryLoadTestTenant();
	public readonly recipients = new MemoryRecipients();
	public readonly notifications = new RecordingNotifications();
	public readonly emails = new RecordingEmails();
	public readonly purge = new RecordingPurge();
	/** Every operation run, writes and reads alike, in order. */
	public readonly operations: string[] = [];

	/** `loadTests`: a test's own variant of the runs (one that misbehaves on purpose). */
	public constructor(replacements: { readonly loadTests?: MemoryLoadTests } = {}) {
		this.loadTests = replacements.loadTests ?? new MemoryLoadTests();
	}

	public scope(): OperationsScope {
		return {
			servers: this.servers,
			history: this.history,
			alerts: this.alerts,
			settings: this.settings,
			recipients: this.recipients,
			backups: this.backups,
			restoreDrills: this.restoreDrills,
			statusIncidents: this.statusIncidents,
			loadTests: this.loadTests,
			loadTestTenant: this.loadTestTenant,
			emails: this.emails,
			notifications: this.notifications,
			purge: this.purge,
		};
	}

	public run<TResult>(_actor: ActorContext, work: (scope: OperationsScope) => Promise<TResult>): Promise<TResult> {
		this.operations.push("run");
		return work(this.scope());
	}

	public runSystemOperation<TResult>(operation: SystemOperationName, _actor: ActorContext, work: (scope: OperationsScope) => Promise<TResult>): Promise<TResult> {
		this.operations.push(operation);
		return work(this.scope());
	}

	public read<TResult>(_actor: ActorContext, work: (scope: OperationsReadScope) => Promise<TResult>): Promise<TResult> {
		this.operations.push("read");
		return work(this.scope());
	}

	public readAs<TResult>(operation: SystemOperationName, _actor: ActorContext, work: (scope: OperationsReadScope) => Promise<TResult>): Promise<TResult> {
		this.operations.push(operation);
		return work(this.scope());
	}
}
