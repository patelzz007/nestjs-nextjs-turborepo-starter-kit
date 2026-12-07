// ============================================
// infrastructure/persistence/prisma-ops-settings.repository.ts — the console's one settings row (split out by A-12)
// ============================================
// Design patterns:
//   - REPOSITORY: implements `OpsSettingsRepository` on the transaction it is given.
//   - Lazy initialisation: the single row is created with the shared defaults the first time anything reads it
//     (idempotent upsert on the unique key), so a fresh database needs no seed for the console to work.

import {
	LOAD_TEST_DEFAULT_CAPS,
	OPS_DEFAULT_ALERT_SETTINGS,
	OPS_DEFAULT_BACKUP_SCHEDULE,
	type LoadTestCaps,
	type OpsAlertSettings,
	type OpsBackupSchedule,
} from "@workspace/shared";

import type { OpsSettingsRecord, OpsSettingsRepository } from "../../application/ports/operations-repositories.port";
import type { Db } from "./ops-row-mapping";

/** The one settings row's key (`OpsSettings.key`). */
const SETTINGS_KEY = "default";

/** Alert thresholds, the backup schedule and the load-test caps, all in one row. */
export class PrismaOpsSettingsRepository implements OpsSettingsRepository {
	public constructor(private readonly db: Db) {}

	/** The one row; created with the defaults the first time anything reads it (idempotent: upsert on the unique key). */
	public async get(): Promise<OpsSettingsRecord> {
		const row = await this.db.opsSettings.upsert({
			where: { key: SETTINGS_KEY },
			update: {},
			create: {
				key: SETTINGS_KEY,
				cpuPercent: OPS_DEFAULT_ALERT_SETTINGS.cpuPercent,
				cpuSustainMinutes: OPS_DEFAULT_ALERT_SETTINGS.cpuSustainMinutes,
				memoryPercent: OPS_DEFAULT_ALERT_SETTINGS.memoryPercent,
				diskPercent: OPS_DEFAULT_ALERT_SETTINGS.diskPercent,
				silentAfterMinutes: OPS_DEFAULT_ALERT_SETTINGS.silentAfterMinutes,
				tlsWarnDays: OPS_DEFAULT_ALERT_SETTINGS.tlsWarnDays,
				extraRecipients: [...OPS_DEFAULT_ALERT_SETTINGS.extraRecipients],
				backupHour: OPS_DEFAULT_BACKUP_SCHEDULE.backupHour,
				backupRetentionDays: OPS_DEFAULT_BACKUP_SCHEDULE.retentionDays,
				loadMaxVus: LOAD_TEST_DEFAULT_CAPS.maxVirtualUsers,
				loadMaxRps: LOAD_TEST_DEFAULT_CAPS.maxRequestsPerSecond,
				loadMaxMinutes: LOAD_TEST_DEFAULT_CAPS.maxMinutes,
				loadMaxSoakMinutes: LOAD_TEST_DEFAULT_CAPS.maxSoakMinutes,
			},
		});
		return {
			alerts: {
				cpuPercent: row.cpuPercent,
				cpuSustainMinutes: row.cpuSustainMinutes,
				memoryPercent: row.memoryPercent,
				diskPercent: row.diskPercent,
				silentAfterMinutes: row.silentAfterMinutes,
				tlsWarnDays: row.tlsWarnDays,
				extraRecipients: row.extraRecipients,
			},
			backup: { backupHour: row.backupHour, retentionDays: row.backupRetentionDays },
			loadTestCaps: { maxVirtualUsers: row.loadMaxVus, maxRequestsPerSecond: row.loadMaxRps, maxMinutes: row.loadMaxMinutes, maxSoakMinutes: row.loadMaxSoakMinutes },
		};
	}

	public async updateAlerts(settings: OpsAlertSettings): Promise<void> {
		await this.get();
		await this.db.opsSettings.update({ where: { key: SETTINGS_KEY }, data: { ...settings, extraRecipients: [...settings.extraRecipients] } });
	}

	public async updateBackupSchedule(schedule: OpsBackupSchedule): Promise<void> {
		await this.get();
		await this.db.opsSettings.update({ where: { key: SETTINGS_KEY }, data: { backupHour: schedule.backupHour, backupRetentionDays: schedule.retentionDays } });
	}

	public async updateLoadTestCaps(caps: LoadTestCaps): Promise<void> {
		await this.get();
		await this.db.opsSettings.update({
			where: { key: SETTINGS_KEY },
			data: { loadMaxVus: caps.maxVirtualUsers, loadMaxRps: caps.maxRequestsPerSecond, loadMaxMinutes: caps.maxMinutes, loadMaxSoakMinutes: caps.maxSoakMinutes },
		});
	}
}
