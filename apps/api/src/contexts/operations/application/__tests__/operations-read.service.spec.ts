import { Readable } from "node:stream";

import { epochMs, LOAD_TEST_DEFAULT_CAPS, OPS_DEFAULT_BACKUP_SCHEDULE, OPS_INSTANCE_DOWN_AFTER_MS, type OpsCloudProvider, type OpsCloudServerFacts } from "@workspace/shared";
import { describe, expect, it } from "vitest";

import { LoadTestNotFoundError, OpsBackupNotFoundError, OpsInstanceNotFoundError, OpsServerNotFoundError } from "../../domain/errors/operations.errors";
import type { BackupStoragePort, StoredBackup } from "../ports/backup.ports";
import type { CloudServerFactsPort, CloudServerFactsResult } from "../ports/cloud-server-facts.port";
import { OperationsReadService } from "../services/operations-read.service";
import { FakeClock, FakeLiveStore, serverRecord, superAdminActor } from "./fakes/operations.fakes";
import {
	alertRecord,
	backupRecord,
	instanceLive,
	instancePoint,
	loadTestPoint,
	loadTestRunRecord,
	OperationsStore,
	serverLiveSample,
	serverPoint,
} from "./fakes/operations-store.fakes";

const NOW = Date.UTC(2026, 10, 1, 2, 30);
const SERVER_ID = serverRecord().id;
const OTHER_SERVER_ID = "22222222-2222-4222-8222-222222222222";
const FACTS: OpsCloudServerFacts = {
	provider: "DIGITALOCEAN",
	name: "web-01",
	region: "sgp1",
	plan: "s-2vcpu-4gb",
	vcpus: 2,
	memoryMb: 4_096,
	diskGb: 80,
	status: "active",
	running: true,
	publicIpv4: "203.0.113.10",
	createdAt: null,
};

class FakeCloud implements CloudServerFactsPort {
	public constructor(private readonly result: CloudServerFactsResult) {}

	public configuredProviders(): readonly OpsCloudProvider[] {
		return ["DIGITALOCEAN"];
	}

	public factsOf(): Promise<CloudServerFactsResult> {
		return Promise.resolve(this.result);
	}
}

class FakeBackupStorage implements BackupStoragePort {
	public constructor(private readonly present: boolean) {}

	public store(): Promise<StoredBackup> {
		return Promise.reject(new Error("not used"));
	}

	public open(): Promise<Readable | null> {
		return Promise.resolve(this.present ? Readable.from([Buffer.from("PGDMP")]) : null);
	}

	public remove(): Promise<void> {
		return Promise.resolve();
	}
}

interface ReadFixture {
	readonly store: OperationsStore;
	readonly live: FakeLiveStore;
	readonly reads: OperationsReadService;
}

function fixture(
	options: { readonly cloud?: CloudServerFactsResult; readonly stored?: boolean; readonly loadTestingEnabled?: boolean; readonly ready?: boolean } = {},
): ReadFixture {
	const store = new OperationsStore();
	const live = new FakeLiveStore();
	const ready = options.ready ?? true;
	const availability = (): { readonly ready: true } | { readonly ready: false; readonly reason: string } => (ready ? { ready: true } : { ready: false, reason: "not set up" });
	return {
		store,
		live,
		reads: new OperationsReadService({
			reads: store,
			live,
			cloud: new FakeCloud(options.cloud ?? { kind: "facts", facts: FACTS }),
			clock: new FakeClock(NOW),
			dump: {
				availability,
				versions: () => Promise.reject(new Error("not used")),
				dump: () => Promise.reject(new Error("not used")),
			},
			backupStorage: new FakeBackupStorage(options.stored ?? true),
			restoreDrill: { availability },
			loadTesting: { enabled: options.loadTestingEnabled ?? true, allowProduction: false, isProduction: false, queueAvailable: true },
		}),
	};
}

describe("OperationsReadService servers", () => {
	it("lists every server with its live sample and only its own open alerts, inside the overview", async () => {
		const { store, live, reads } = fixture();
		store.servers.seed(serverRecord({ name: "web-01" }), "hash-1");
		store.servers.seed(serverRecord({ id: OTHER_SERVER_ID, name: "web-02" }), "hash-2");
		await live.putServerLive(SERVER_ID, serverLiveSample({ sampledAt: epochMs(NOW) }));
		await live.putDependencies([]);
		store.alerts.rows.push(
			alertRecord({ id: "019a0000-0000-7000-8000-0000000000a1", subjectKind: "SERVER", subjectId: SERVER_ID, rule: "CPU_HIGH" }),
			alertRecord({ id: "019a0000-0000-7000-8000-0000000000a2", subjectKind: "SERVER", subjectId: OTHER_SERVER_ID, rule: "CPU_HIGH" }),
			alertRecord({ id: "019a0000-0000-7000-8000-0000000000a3", subjectKind: "DEPENDENCY", subjectId: SERVER_ID }),
		);

		const overview = await reads.overview(superAdminActor());

		expect(overview.servers.map((server) => [server.name, server.openAlerts, server.live === null])).toEqual([
			["web-01", 1, false],
			["web-02", 1, true],
		]);
		expect(overview.openAlerts).toHaveLength(3);
		expect(overview.cloudProviders).toEqual(["DIGITALOCEAN"]);
		expect(store.alerts.listed).toEqual(["OPEN"]);
	});

	it("shows a cloud server with its provider's facts and only its own alerts", async () => {
		const { store, live, reads } = fixture();
		store.servers.seed(serverRecord(), "hash-1");
		await live.putServerLive(SERVER_ID, serverLiveSample({ sampledAt: epochMs(NOW) }));
		store.alerts.rows.push(
			alertRecord({ subjectKind: "SERVER", subjectId: SERVER_ID, rule: "DISK_HIGH" }),
			alertRecord({ subjectKind: "SERVER", subjectId: OTHER_SERVER_ID, rule: "DISK_HIGH" }),
			alertRecord({ subjectKind: "ENDPOINT", subjectId: SERVER_ID, rule: "ENDPOINT_DOWN" }),
		);

		const detail = await reads.server(superAdminActor(), SERVER_ID);

		expect(detail).toMatchObject({ openAlerts: 1, cloud: FACTS, cloudError: null });
		expect(detail.live).not.toBeNull();
	});

	it("says why a provider gave no facts, and asks none for a server outside a cloud or without its id", async () => {
		const unavailable = fixture({ cloud: { kind: "unavailable", reason: "DIGITALOCEAN could not be reached" } });
		unavailable.store.servers.seed(serverRecord(), "hash-1");
		expect(await unavailable.reads.server(superAdminActor(), SERVER_ID)).toMatchObject({ cloud: null, cloudError: "DIGITALOCEAN could not be reached", live: null });

		const local = fixture();
		local.store.servers.seed(serverRecord({ provider: "LOCAL" }), "hash-1");
		expect(await local.reads.server(superAdminActor(), SERVER_ID)).toMatchObject({ cloud: null, cloudError: null });

		const unnamed = fixture();
		unnamed.store.servers.seed(serverRecord({ providerServerId: null }), "hash-1");
		expect(await unnamed.reads.server(superAdminActor(), SERVER_ID)).toMatchObject({ cloud: null, cloudError: null });
	});

	it("reads a known server's history and refuses an unknown server", async () => {
		const { store, reads } = fixture();
		store.history.serverPointList = [serverPoint(NOW - 60_000)];
		await expect(reads.server(superAdminActor(), SERVER_ID)).rejects.toBeInstanceOf(OpsServerNotFoundError);
		await expect(reads.serverHistory(superAdminActor(), SERVER_ID, "1h")).rejects.toBeInstanceOf(OpsServerNotFoundError);

		store.servers.seed(serverRecord(), "hash-1");
		const history = await reads.serverHistory(superAdminActor(), SERVER_ID, "1h");
		expect(history).toMatchObject({ resolution: "MINUTE", points: [serverPoint(NOW - 60_000)] });
	});
});

describe("OperationsReadService instances and dependencies", () => {
	it("lists instances by service, host and start, each up or down by its last heartbeat", async () => {
		const { live, reads } = fixture();
		const fresh = epochMs(NOW);
		await live.putInstance(instanceLive({ instanceId: "c", service: "api", hostname: "host-b", sampledAt: fresh }));
		await live.putInstance(instanceLive({ instanceId: "b2", service: "api", hostname: "host-a", startedAt: epochMs(NOW - 1_000), sampledAt: fresh }));
		await live.putInstance(
			instanceLive({ instanceId: "b1", service: "api", hostname: "host-a", startedAt: epochMs(NOW - 2_000), sampledAt: epochMs(NOW - OPS_INSTANCE_DOWN_AFTER_MS - 1) }),
		);
		await live.putInstance(instanceLive({ instanceId: "a", service: "analytics-consumer", hostname: "host-z", sampledAt: fresh }));

		const { instances } = await reads.instances();

		expect(instances.map((instance) => [instance.instanceId, instance.health])).toEqual([
			["a", "UP"],
			["b1", "DOWN"],
			["b2", "UP"],
			["c", "UP"],
		]);
	});

	it("reads an instance's history while it has history or still beats, and refuses one it knows nothing of", async () => {
		const { store, live, reads } = fixture();
		await expect(reads.instanceHistory(superAdminActor(), "ghost", "24h")).rejects.toBeInstanceOf(OpsInstanceNotFoundError);

		await live.putInstance(instanceLive({ instanceId: "beating" }));
		await expect(reads.instanceHistory(superAdminActor(), "beating", "24h")).resolves.toMatchObject({ points: [] });

		store.history.instancePointList = [instancePoint(NOW - 3_600_000)];
		await expect(reads.instanceHistory(superAdminActor(), "retired", "24h")).resolves.toMatchObject({ points: [instancePoint(NOW - 3_600_000)] });
	});

	it("reads the latest dependency checks, a dependency's history, the alerts and the alert settings", async () => {
		const { store, live, reads } = fixture();
		await live.putDependencies([{ dependency: "REDIS", health: "UP", configured: true, latencyMs: 2, checkedAt: epochMs(NOW), error: null, stats: null }]);
		store.alerts.rows.push(alertRecord());

		expect((await reads.dependencies()).dependencies.map((status) => status.dependency)).toEqual(["REDIS"]);
		expect(await reads.dependencyHistory(superAdminActor(), "REDIS", "7d")).toMatchObject({ resolution: "HOUR", points: [] });
		expect((await reads.alerts(superAdminActor(), "ALL")).alerts).toEqual([alertRecord()]);
		expect(store.alerts.listed).toEqual(["ALL"]);
		expect(await reads.alertSettings(superAdminActor())).toEqual(store.settings.settings.alerts);
	});
});

describe("OperationsReadService backups", () => {
	it("lists the backups, the recent restore drills, the schedule and whether storage and drills are set up", async () => {
		const { store, reads } = fixture({ ready: false });
		store.backups.seed(backupRecord());
		await store.restoreDrills.record({
			backupId: backupRecord().id,
			startedAt: epochMs(NOW),
			finishedAt: epochMs(NOW),
			outcome: "FAILED",
			tablesChecked: 1,
			rowsRestored: 1,
			failures: ["a table is missing"],
			migration: null,
		});

		const list = await reads.backups(superAdminActor());

		expect(list.backups.map((backup) => backup.id)).toEqual([backupRecord().id]);
		expect(list.restoreDrills.map((drill) => drill.failures)).toEqual([["a table is missing"]]);
		expect(list).toMatchObject({ restoreDrillConfigured: false, storageConfigured: false, schedule: OPS_DEFAULT_BACKUP_SCHEDULE });
		expect(list.nextScheduledAt).toBeGreaterThan(NOW);
	});

	it("streams a succeeded backup's stored file under its download name", async () => {
		const { store, reads } = fixture();
		store.backups.seed(backupRecord({ createdAt: epochMs(Date.UTC(2026, 10, 1, 2, 0, 0, 5)) }));

		const file = await reads.backupFile(superAdminActor(), backupRecord().id);

		expect(file.fileName).toBe("backup-2026-11-01T02-00-00-005Z.dump");
		expect(file.sizeBytes).toBe(backupRecord().sizeBytes);
	});

	it.each([
		["unknown", null],
		["not succeeded", backupRecord({ status: "FAILED" })],
		["without a container", backupRecord({ storageContainer: null })],
		["without a path", backupRecord({ storagePath: null })],
	])("answers not found for a backup that is %s", async (_label: string, record: ReturnType<typeof backupRecord> | null) => {
		const { store, reads } = fixture();
		if (record !== null) {
			store.backups.seed(record);
		}
		await expect(reads.backupFile(superAdminActor(), backupRecord().id)).rejects.toBeInstanceOf(OpsBackupNotFoundError);
	});

	it("answers not found when the stored file is gone", async () => {
		const { store, reads } = fixture({ stored: false });
		store.backups.seed(backupRecord());

		await expect(reads.backupFile(superAdminActor(), backupRecord().id)).rejects.toBeInstanceOf(OpsBackupNotFoundError);
	});
});

describe("OperationsReadService load tests", () => {
	it("shows the runs, the caps and the load-test users, with why load testing is off when it is", async () => {
		const on = fixture();
		on.store.loadTests.seed(loadTestRunRecord());
		on.store.loadTestTenant.userCount = 12;
		expect(await on.reads.loadTests(superAdminActor())).toMatchObject({ enabled: true, disabledReason: null, caps: LOAD_TEST_DEFAULT_CAPS, loadTestUsers: 12 });

		const off = fixture({ loadTestingEnabled: false });
		const overview = await off.reads.loadTests(superAdminActor());
		expect(overview.enabled).toBe(false);
		expect(overview.disabledReason).toContain("LOAD_TESTING_ENABLED");
	});

	it("shows a run with its seconds, steps and every server's load over its window", async () => {
		const { store, reads } = fixture();
		store.loadTests.seed(loadTestRunRecord({ finishedAt: epochMs(NOW - 1_000) }));
		store.loadTests.pointsByRun.set(loadTestRunRecord().id, [loadTestPoint(0)]);
		store.loadTests.stepsByRun.set(loadTestRunRecord().id, [{ step: "sign-in", requests: 10, failures: 0, p50Ms: 10, p95Ms: 20, p99Ms: 30 }]);
		store.servers.seed(serverRecord({ name: "web-01" }), "hash-1");
		store.servers.seed(serverRecord({ id: OTHER_SERVER_ID, name: "web-02" }), "hash-2");
		store.history.serverMinutes.set(SERVER_ID, [serverPoint(NOW - 120_000, { cpuPercentAvg: 70, memoryUsedBytes: 1_000, memoryTotalBytes: 4_000 })]);

		const detail = await reads.loadTest(superAdminActor(), loadTestRunRecord().id);

		expect(detail.points).toEqual([loadTestPoint(0)]);
		expect(detail.steps.map((step) => step.step)).toEqual(["sign-in"]);
		expect(detail.servers).toEqual([
			{ serverId: SERVER_ID, name: "web-01", points: [{ at: NOW - 120_000, cpuPercent: 70, memoryPercent: 25 }] },
			{ serverId: OTHER_SERVER_ID, name: "web-02", points: [] },
		]);
	});

	it("reads a run that has not started or finished over its life so far, and refuses an unknown run", async () => {
		const { store, reads } = fixture();
		await expect(reads.loadTest(superAdminActor(), loadTestRunRecord().id)).rejects.toBeInstanceOf(LoadTestNotFoundError);

		store.loadTests.seed(loadTestRunRecord({ status: "QUEUED", startedAt: null }));
		await expect(reads.loadTest(superAdminActor(), loadTestRunRecord().id)).resolves.toMatchObject({ run: { status: "QUEUED" }, servers: [] });
	});
});
