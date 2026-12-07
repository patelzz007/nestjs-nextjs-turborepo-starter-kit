// ============================================
// infrastructure/persistence/prisma-ops-backup.repository.ts — database backups (split out by plan item A-12)
// ============================================
// Design patterns:
//   - REPOSITORY: implements `OpsBackupRepository` on the transaction it is given.
//   - Data Mapper: `toBackup` maps the row, with its requester's name joined in one batched read (no N+1).

import type { OpsBackup as OpsBackupRow } from "@prisma/client";
import { OPS_ERROR_MAX_LENGTH, type EpochMs } from "@workspace/shared";

import type { OpsBackupRecord, OpsBackupRepository } from "../../application/ports/operations-repositories.port";
import { epoch, epochOrNull, LIVE, numberOrNull, whole, type Db } from "./ops-row-mapping";

/** `OpsBackup.pgDumpVersion` / `serverVersion` are `VarChar(100)`. */
const VERSION_TEXT_MAX_LENGTH = 100;
/** The newest backups a list shows. */
const BACKUP_LIST_LIMIT = 200;

type BackupRow = OpsBackupRow & { readonly requestedByName: string | null };

function toBackup(row: BackupRow): OpsBackupRecord {
	return {
		id: row.id,
		status: row.status,
		trigger: row.trigger,
		requestedByName: row.requestedByName,
		createdAt: epoch(row.createdAt),
		startedAt: epochOrNull(row.startedAt),
		finishedAt: epochOrNull(row.finishedAt),
		sizeBytes: numberOrNull(row.sizeBytes),
		checksum: row.checksum,
		pgDumpVersion: row.pgDumpVersion,
		serverVersion: row.serverVersion,
		pinned: row.pinned,
		error: row.error,
		storageContainer: row.storageContainer,
		storagePath: row.storagePath,
	};
}

/** A backup with its requester's name (null for a scheduled one, or a requester no longer found). */
function backupNamed(row: OpsBackupRow, names: ReadonlyMap<string, string>): OpsBackupRecord {
	return toBackup({ ...row, requestedByName: row.requestedById === null ? null : (names.get(row.requestedById) ?? null) });
}

/** Backups: queued, run, finished (succeeded with its object, or failed with its error), pinned and removed. */
export class PrismaOpsBackupRepository implements OpsBackupRepository {
	public constructor(private readonly db: Db) {}

	public async list(): Promise<readonly OpsBackupRecord[]> {
		return this.withNames(await this.db.opsBackup.findMany({ where: LIVE, orderBy: { createdAt: "desc" }, take: BACKUP_LIST_LIMIT }));
	}

	public async latestSucceeded(): Promise<OpsBackupRecord | null> {
		const row = await this.db.opsBackup.findFirst({ where: { status: "SUCCEEDED", ...LIVE }, orderBy: { finishedAt: "desc" } });
		return row === null ? null : this.recordOf(row);
	}

	public async find(backupId: string): Promise<OpsBackupRecord | null> {
		const row = await this.db.opsBackup.findFirst({ where: { id: backupId, ...LIVE } });
		return row === null ? null : this.recordOf(row);
	}

	public async findActive(): Promise<OpsBackupRecord | null> {
		const row = await this.db.opsBackup.findFirst({ where: { status: { in: ["QUEUED", "RUNNING"] }, ...LIVE }, orderBy: { createdAt: "desc" } });
		return row === null ? null : this.recordOf(row);
	}

	public async lastScheduledAt(): Promise<EpochMs | null> {
		const row = await this.db.opsBackup.findFirst({ where: { trigger: "SCHEDULED" }, orderBy: { createdAt: "desc" }, select: { createdAt: true } });
		return row === null ? null : epoch(row.createdAt);
	}

	public async create(backup: { readonly trigger: "MANUAL" | "SCHEDULED"; readonly requestedById: string | null }): Promise<OpsBackupRecord> {
		const row = await this.db.opsBackup.create({ data: { status: "QUEUED", trigger: backup.trigger, requestedById: backup.requestedById } });
		return this.recordOf(row);
	}

	public async markRunning(backupId: string, now: EpochMs, versions: { readonly pgDumpVersion: string; readonly serverVersion: string }): Promise<void> {
		await this.db.opsBackup.update({
			where: { id: backupId },
			data: {
				status: "RUNNING",
				startedAt: BigInt(now),
				pgDumpVersion: versions.pgDumpVersion.slice(0, VERSION_TEXT_MAX_LENGTH),
				serverVersion: versions.serverVersion.slice(0, VERSION_TEXT_MAX_LENGTH),
			},
		});
	}

	public async markFinished(
		backupId: string,
		outcome:
			| {
					readonly status: "SUCCEEDED";
					readonly at: EpochMs;
					readonly sizeBytes: number;
					readonly checksum: string;
					readonly storageContainer: string;
					readonly storagePath: string;
			  }
			| { readonly status: "FAILED"; readonly at: EpochMs; readonly error: string },
	): Promise<void> {
		await this.db.opsBackup.update({
			where: { id: backupId },
			data:
				outcome.status === "SUCCEEDED"
					? {
							status: "SUCCEEDED",
							finishedAt: BigInt(outcome.at),
							sizeBytes: whole(outcome.sizeBytes),
							checksum: outcome.checksum,
							storageContainer: outcome.storageContainer,
							storagePath: outcome.storagePath,
							error: null,
						}
					: { status: "FAILED", finishedAt: BigInt(outcome.at), error: outcome.error.slice(0, OPS_ERROR_MAX_LENGTH) },
		});
	}

	public async setPinned(backupId: string, pinned: boolean): Promise<OpsBackupRecord> {
		const row = await this.db.opsBackup.update({ where: { id: backupId }, data: { pinned } });
		return this.recordOf(row);
	}

	public async remove(backupId: string, now: EpochMs, actorUserId: string | null): Promise<void> {
		await this.db.opsBackup.update({ where: { id: backupId }, data: { isDeleted: true, deletedAt: BigInt(now), deletedBy: actorUserId } });
	}

	private async withNames(rows: readonly OpsBackupRow[]): Promise<OpsBackupRecord[]> {
		const names = await this.requesterNames(rows);
		return rows.map((row) => backupNamed(row, names));
	}

	private async recordOf(row: OpsBackupRow): Promise<OpsBackupRecord> {
		return backupNamed(row, await this.requesterNames([row]));
	}

	/** Who asked for each backup (a scheduled one has no requester). */
	private async requesterNames(rows: readonly OpsBackupRow[]): Promise<ReadonlyMap<string, string>> {
		const ids: string[] = [...new Set(rows.flatMap((row) => (row.requestedById === null ? [] : [row.requestedById])))];
		const users = ids.length === 0 ? [] : await this.db.user.findMany({ where: { id: { in: ids } }, select: { id: true, fullName: true } });
		return new Map<string, string>(users.map((user): [string, string] => [user.id, user.fullName]));
	}
}
