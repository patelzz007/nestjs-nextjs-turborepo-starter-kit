import { Readable } from "node:stream";

import { epochMs, OPS_BACKUP_DOWNLOAD_TTL_SECONDS, type EpochMs } from "@workspace/shared";
import { describe, expect, it } from "vitest";

import { createTestTypedConfig } from "../../../../../e2e/support/test-api-env";
import {
	OpsBackupInProgressError,
	OpsBackupNotConfiguredError,
	OpsBackupNotFoundError,
	OpsBackupNotReadyError,
	OpsBackupStepUpRequiredError,
} from "../../domain/errors/operations.errors";
import {
	CreateOpsBackupCommand,
	DeleteOpsBackupCommand,
	IssueOpsBackupDownloadCommand,
	PinOpsBackupCommand,
	UpdateOpsBackupScheduleCommand,
} from "../commands/backups/backup.commands";
import {
	CreateOpsBackupHandler,
	DeleteOpsBackupHandler,
	IssueOpsBackupDownloadHandler,
	PinOpsBackupHandler,
	UpdateOpsBackupScheduleHandler,
} from "../commands/backups/backup.handlers";
import type { BackupQueuePort, BackupStoragePort, DatabaseDumpPort, RunningDump, StoredBackup } from "../ports/backup.ports";
import { BackupRunner, backupObjectPath } from "../services/backup-runner";
import { FakeClock, FakeLiveStore, superAdminActor } from "./fakes/operations.fakes";
import { backupRecord, OperationsStore } from "./fakes/operations-store.fakes";

/** 03:30 UTC: inside the default 03:00 backup hour when the platform's zone is UTC. */
const NOW = Date.UTC(2026, 10, 20, 3, 30);
const DAY_MS = 86_400_000;
const OPERATOR_ID = "00000000-0000-4000-8000-000000000001";
/** Where `backupRecord()` says its file is stored. */
const SEEDED_OBJECT = "backups/backups/2026/11/backup.dump";
const STORED: StoredBackup = { container: "backups", path: "backups/2026/11/b.dump", sizeBytes: 2_048, checksum: "d".repeat(64) };

class FakeDump implements DatabaseDumpPort {
	public constructor(
		private readonly ready = true,
		private readonly exit: () => Promise<void> = (): Promise<void> => Promise.resolve(),
		private readonly versionsFailWith: Error | null = null,
	) {}

	public availability(): { readonly ready: true } | { readonly ready: false; readonly reason: string } {
		return this.ready ? { ready: true } : { ready: false, reason: "pg_dump is not installed here" };
	}

	public versions(): Promise<{ readonly pgDumpVersion: string; readonly serverVersion: string }> {
		return this.versionsFailWith === null ? Promise.resolve({ pgDumpVersion: "18.6", serverVersion: "18.6" }) : Promise.reject(this.versionsFailWith);
	}

	public dump(): Promise<RunningDump> {
		return Promise.resolve({ stream: Readable.from([Buffer.from("PGDMP")]), finished: this.exit() });
	}
}

class FakeStorage implements BackupStoragePort {
	public readonly removed: string[] = [];

	public constructor(
		private readonly storeOutcome: () => Promise<StoredBackup> = (): Promise<StoredBackup> => Promise.resolve(STORED),
		private readonly removeFails = false,
	) {}

	public store(): Promise<StoredBackup> {
		return this.storeOutcome();
	}

	public open(): Promise<Readable | null> {
		return Promise.resolve(null);
	}

	public remove(container: string, path: string): Promise<void> {
		this.removed.push(`${container}/${path}`);
		return this.removeFails ? Promise.reject(new Error("storage unreachable")) : Promise.resolve();
	}
}

class FakeQueue implements BackupQueuePort {
	public readonly queued: string[] = [];

	public enqueue(backupId: string): Promise<void> {
		this.queued.push(backupId);
		return Promise.resolve();
	}
}

function runner(options: { readonly dump?: DatabaseDumpPort; readonly storage?: FakeStorage; readonly store?: OperationsStore } = {}): {
	readonly runner: BackupRunner;
	readonly store: OperationsStore;
	readonly storage: FakeStorage;
	readonly queue: FakeQueue;
} {
	const store = options.store ?? new OperationsStore();
	const storage = options.storage ?? new FakeStorage();
	const queue = new FakeQueue();
	return {
		runner: new BackupRunner({ uow: store, dump: options.dump ?? new FakeDump(), storage, queue, clock: new FakeClock(NOW), actor: superAdminActor(), timeZone: "UTC" }),
		store,
		storage,
		queue,
	};
}

describe("CreateOpsBackupHandler", () => {
	it("queues a manual backup for the operator and hands it to the worker", async () => {
		const store = new OperationsStore();
		const queue = new FakeQueue();

		const backup = await new CreateOpsBackupHandler(store, new FakeDump(), queue).execute(new CreateOpsBackupCommand(superAdminActor(OPERATOR_ID)));

		expect(backup).toMatchObject({ status: "QUEUED", trigger: "MANUAL", requestedByName: "Operator" });
		expect(queue.queued).toEqual([backup.id]);
		expect(Object.keys(backup)).not.toContain("storagePath");
	});

	it("refuses where backups are not set up, and while another is queued or running", async () => {
		const store = new OperationsStore();
		await expect(new CreateOpsBackupHandler(store, new FakeDump(false), new FakeQueue()).execute(new CreateOpsBackupCommand(superAdminActor()))).rejects.toBeInstanceOf(
			OpsBackupNotConfiguredError,
		);

		store.backups.seed(backupRecord({ status: "RUNNING" }));
		await expect(new CreateOpsBackupHandler(store, new FakeDump(), new FakeQueue()).execute(new CreateOpsBackupCommand(superAdminActor()))).rejects.toBeInstanceOf(
			OpsBackupInProgressError,
		);
	});
});

describe("PinOpsBackupHandler", () => {
	it("pins a backup, and refuses an unknown one", async () => {
		const store = new OperationsStore();
		store.backups.seed(backupRecord());
		const pin = new PinOpsBackupHandler(store);

		expect((await pin.execute(new PinOpsBackupCommand(superAdminActor(), backupRecord().id, true))).pinned).toBe(true);
		await expect(pin.execute(new PinOpsBackupCommand(superAdminActor(), "missing", true))).rejects.toBeInstanceOf(OpsBackupNotFoundError);
	});
});

describe("DeleteOpsBackupHandler", () => {
	it("removes a finished backup's row, then its stored file", async () => {
		const store = new OperationsStore();
		store.backups.seed(backupRecord());
		const storage = new FakeStorage();

		expect(await new DeleteOpsBackupHandler(store, storage, new FakeClock(NOW)).execute(new DeleteOpsBackupCommand(superAdminActor(OPERATOR_ID), backupRecord().id))).toEqual({
			success: true,
		});

		expect(store.backups.removed).toEqual([{ backupId: backupRecord().id, actorUserId: OPERATOR_ID }]);
		expect(storage.removed).toEqual([SEEDED_OBJECT]);
	});

	it("removes a failed backup that never stored a file without touching storage", async () => {
		const store = new OperationsStore();
		store.backups.seed(backupRecord({ status: "FAILED", storageContainer: null, storagePath: null }));
		const storage = new FakeStorage();

		await new DeleteOpsBackupHandler(store, storage, new FakeClock(NOW)).execute(new DeleteOpsBackupCommand(superAdminActor(), backupRecord().id));

		expect(storage.removed).toEqual([]);
	});

	it("keeps the stored file of a row that names a container but no path", async () => {
		const store = new OperationsStore();
		store.backups.seed(backupRecord({ storagePath: null }));
		const storage = new FakeStorage();

		await new DeleteOpsBackupHandler(store, storage, new FakeClock(NOW)).execute(new DeleteOpsBackupCommand(superAdminActor(), backupRecord().id));

		expect(storage.removed).toEqual([]);
	});

	it("refuses an unknown backup and one still queued or running", async () => {
		const store = new OperationsStore();
		const remove = new DeleteOpsBackupHandler(store, new FakeStorage(), new FakeClock(NOW));
		await expect(remove.execute(new DeleteOpsBackupCommand(superAdminActor(), "missing"))).rejects.toBeInstanceOf(OpsBackupNotFoundError);

		store.backups.seed(backupRecord({ status: "QUEUED" }));
		await expect(remove.execute(new DeleteOpsBackupCommand(superAdminActor(), backupRecord().id))).rejects.toBeInstanceOf(OpsBackupNotReadyError);
		store.backups.seed(backupRecord({ status: "RUNNING" }));
		await expect(remove.execute(new DeleteOpsBackupCommand(superAdminActor(), backupRecord().id))).rejects.toBeInstanceOf(OpsBackupNotReadyError);
	});
});

describe("UpdateOpsBackupScheduleHandler", () => {
	it("saves the schedule and answers with it", async () => {
		const store = new OperationsStore();
		const schedule = { backupHour: 4, retentionDays: 30 };

		expect(await new UpdateOpsBackupScheduleHandler(store).execute(new UpdateOpsBackupScheduleCommand(superAdminActor(), schedule))).toEqual(schedule);
		expect(store.settings.settings.backup).toEqual(schedule);
	});
});

describe("IssueOpsBackupDownloadHandler", () => {
	const config = createTestTypedConfig();
	const fresh: EpochMs = epochMs(NOW - 1_000);

	function handler(store: OperationsStore, live: FakeLiveStore = new FakeLiveStore()): IssueOpsBackupDownloadHandler {
		return new IssueOpsBackupDownloadHandler(store, live, new FakeClock(NOW), config);
	}

	it("issues a five-minute, one-time link after a fresh second factor", async () => {
		const store = new OperationsStore();
		store.backups.seed(backupRecord({ createdAt: epochMs(Date.UTC(2026, 10, 20, 2, 0, 0, 123)) }));
		const live = new FakeLiveStore();

		const download = await handler(store, live).execute(new IssueOpsBackupDownloadCommand(superAdminActor(), backupRecord().id, fresh));

		const ticket = new URL(download.url).searchParams.get("ticket") ?? "";
		expect(download.url.startsWith(`${config.http.publicUrl}/`)).toBe(true);
		expect(download.url).toContain(`/backups/${backupRecord().id}/file?ticket=`);
		expect(download.expiresAt).toBe(NOW + OPS_BACKUP_DOWNLOAD_TTL_SECONDS * 1_000);
		expect(download.fileName).toBe("backup-2026-11-20T02-00-00-123Z.dump");
		expect(await live.takeTicket(ticket)).toBe(backupRecord().id);
	});

	it("asks for a second factor when there is none or it is older than the step-up window", async () => {
		const store = new OperationsStore();
		store.backups.seed(backupRecord());

		await expect(handler(store).execute(new IssueOpsBackupDownloadCommand(superAdminActor(), backupRecord().id, null))).rejects.toBeInstanceOf(OpsBackupStepUpRequiredError);
		await expect(
			handler(store).execute(new IssueOpsBackupDownloadCommand(superAdminActor(), backupRecord().id, epochMs(NOW - config.mfa.stepUpTtlMs - 1))),
		).rejects.toBeInstanceOf(OpsBackupStepUpRequiredError);
	});

	it("refuses an unknown backup and one that did not succeed", async () => {
		const store = new OperationsStore();
		await expect(handler(store).execute(new IssueOpsBackupDownloadCommand(superAdminActor(), "missing", fresh))).rejects.toBeInstanceOf(OpsBackupNotFoundError);

		store.backups.seed(backupRecord({ status: "FAILED" }));
		await expect(handler(store).execute(new IssueOpsBackupDownloadCommand(superAdminActor(), backupRecord().id, fresh))).rejects.toBeInstanceOf(OpsBackupNotReadyError);
	});
});

describe("BackupRunner.run", () => {
	it("marks the backup running, stores the dump and records where it is", async () => {
		const { runner: backups, store } = runner();

		await backups.run("backup-1");

		expect(store.backups.running).toEqual([{ backupId: "backup-1", at: NOW, pgDumpVersion: "18.6" }]);
		expect(store.backups.finished).toEqual([
			{
				backupId: "backup-1",
				outcome: { status: "SUCCEEDED", at: NOW, sizeBytes: STORED.sizeBytes, checksum: STORED.checksum, storageContainer: STORED.container, storagePath: STORED.path },
			},
		]);
	});

	it("fails the backup with the reason where backups are not set up", async () => {
		const { runner: backups, store } = runner({ dump: new FakeDump(false) });

		await backups.run("backup-1");

		expect(store.backups.finished).toEqual([{ backupId: "backup-1", outcome: { status: "FAILED", at: NOW, error: "pg_dump is not installed here" } }]);
		expect(store.backups.running).toEqual([]);
	});

	it("fails the backup when the upload fails, with the upload's reason", async () => {
		const failing = runner({ storage: new FakeStorage(() => Promise.reject(new Error("bucket refused the upload"))) });
		await failing.runner.run("backup-1");
		expect(failing.store.backups.finished.at(0)?.outcome).toEqual({ status: "FAILED", at: NOW, error: "bucket refused the upload" });
		expect(failing.storage.removed).toEqual([]);
	});

	it("removes the stored object when pg_dump itself failed after the upload", async () => {
		const exitError = runner({ dump: new FakeDump(true, () => Promise.reject(new Error("pg_dump exited with 1"))) });
		await exitError.runner.run("backup-1");
		expect(exitError.store.backups.finished.at(0)?.outcome).toEqual({ status: "FAILED", at: NOW, error: "pg_dump exited with 1" });
		expect(exitError.storage.removed).toEqual([`${STORED.container}/${STORED.path}`]);

		// The clean-up is best effort: storage failing to delete still records the failure.
		const exitText = runner({ dump: new FakeDump(true, () => Promise.reject(new Error("killed"))), storage: new FakeStorage(undefined, true) });
		await exitText.runner.run("backup-1");
		expect(exitText.store.backups.finished.at(0)?.outcome).toEqual({ status: "FAILED", at: NOW, error: "killed" });
		expect(exitText.storage.removed).toEqual([`${STORED.container}/${STORED.path}`]);
	});

	it("fails the backup when the dump tool cannot even report its version", async () => {
		const { runner: backups, store } = runner({ dump: new FakeDump(true, undefined, new Error("pg_dump: command not found")) });

		await backups.run("backup-1");

		expect(store.backups.finished).toEqual([{ backupId: "backup-1", outcome: { status: "FAILED", at: NOW, error: "pg_dump: command not found" } }]);
	});
});

describe("BackupRunner.scheduledCheck", () => {
	it("removes finished backups past their retention with their files, then queues the day's backup", async () => {
		const store = new OperationsStore();
		const old = epochMs(NOW - 20 * DAY_MS);
		store.backups.seed(backupRecord({ id: "old-stored", createdAt: old }));
		store.backups.seed(backupRecord({ id: "old-failed", status: "FAILED", createdAt: old, storageContainer: null, storagePath: null }));
		store.backups.seed(backupRecord({ id: "old-no-path", createdAt: old, storagePath: null }));
		store.backups.seed(backupRecord({ id: "old-pinned", createdAt: old, pinned: true }));
		store.backups.seed(backupRecord({ id: "recent", createdAt: epochMs(NOW - DAY_MS) }));
		const { runner: backups, storage, queue } = runner({ store });

		const queued = await backups.scheduledCheck();

		expect(store.backups.removed.map((entry) => entry.backupId)).toEqual(["old-stored", "old-failed", "old-no-path"]);
		expect(store.backups.removed.every((entry) => entry.actorUserId === null)).toBe(true);
		expect(storage.removed).toEqual([SEEDED_OBJECT]);
		expect(queued).not.toBeNull();
		expect(queue.queued).toEqual([queued]);
		expect((await store.backups.find(queued ?? ""))?.trigger).toBe("SCHEDULED");
	});

	it("keeps going when a retired file cannot be deleted", async () => {
		const store = new OperationsStore();
		store.backups.seed(backupRecord({ id: "old-stored", createdAt: epochMs(NOW - 20 * DAY_MS) }));
		const { runner: backups } = runner({ store, storage: new FakeStorage(undefined, true) });

		await expect(backups.scheduledCheck()).resolves.not.toBeNull();
	});

	it("queues nothing outside the backup hour, after today's backup, or while one is running", async () => {
		const outside = new OperationsStore();
		outside.settings.settings = { ...outside.settings.settings, backup: { backupHour: 5, retentionDays: 14 } };
		await expect(runner({ store: outside }).runner.scheduledCheck()).resolves.toBeNull();

		const taken = new OperationsStore();
		taken.backups.lastScheduled = epochMs(NOW - 1_000);
		await expect(runner({ store: taken }).runner.scheduledCheck()).resolves.toBeNull();

		const busy = new OperationsStore();
		busy.backups.seed(backupRecord({ status: "RUNNING" }));
		const busyRunner = runner({ store: busy });
		await expect(busyRunner.runner.scheduledCheck()).resolves.toBeNull();
		expect(busyRunner.queue.queued).toEqual([]);
	});
});

describe("backupObjectPath", () => {
	it("files a backup under its year and month", () => {
		expect(backupObjectPath("b-1", Date.UTC(2026, 0, 5))).toBe("backups/2026/01/b-1.dump");
	});
});
