// ============================================
// infrastructure/persistence/prisma-ops-alert.repository.ts — alerts and who they go to (split out by plan item A-12)
// ============================================
// Design patterns:
//   - REPOSITORY: `PrismaOpsAlertRepository` implements `OpsAlertRepository`; `PrismaOpsAlertRecipientsReader`
//     implements the read-only `OpsAlertRecipientsReader` port (ISP: a reader that only reads). Both run on the
//     transaction they are given.
//   - Data Mapper: `toAlert` maps the row to the shared `OpsAlert` contract.

import type { OpsAlert as OpsAlertRow } from "@prisma/client";
import type { EpochMs, OpsAlert, OpsAlertStatusFilter } from "@workspace/shared";

import { ADMIN_PANEL_ROLE_NAMES } from "../../../authorization/public-api";
import type { OpsAlertRecipient, OpsAlertRecipientsReader, OpsAlertRepository } from "../../application/ports/operations-repositories.port";
import type { Breach } from "../../domain/policies/alert-rules.policy";
import { epoch, epochOrNull, LIVE, type Db } from "./ops-row-mapping";

function toAlert(row: OpsAlertRow): OpsAlert {
	return {
		id: row.id,
		subjectKind: row.subjectKind,
		subjectId: row.subjectId,
		subjectName: row.subjectName,
		rule: row.rule,
		openedAt: epoch(row.openedAt),
		resolvedAt: epochOrNull(row.resolvedAt),
		thresholdValue: row.thresholdValue,
		peakValue: row.peakValue,
		lastValue: row.lastValue,
		message: row.message,
	};
}

/** The newest alerts a list shows. */
const ALERT_LIST_LIMIT = 200;
/** `OpsAlert.message` is `VarChar(500)`. */
const ALERT_MESSAGE_MAX_LENGTH = 500;
/** `OpsAlert.subjectName` / `subjectId` are `VarChar(200)`. */
const ALERT_SUBJECT_MAX_LENGTH = 200;

/** Alerts: opened from a rule breach, updated while it lasts, resolved, and marked once each notice is sent. */
export class PrismaOpsAlertRepository implements OpsAlertRepository {
	public constructor(private readonly db: Db) {}

	public async list(status: OpsAlertStatusFilter): Promise<readonly OpsAlert[]> {
		const resolvedAt = status === "OPEN" ? null : status === "RESOLVED" ? { not: null } : undefined;
		const rows = await this.db.opsAlert.findMany({
			where: { ...LIVE, ...(resolvedAt === undefined ? {} : { resolvedAt }) },
			orderBy: { openedAt: "desc" },
			take: ALERT_LIST_LIMIT,
		});
		return rows.map(toAlert);
	}

	public async listOpen(): Promise<readonly OpsAlert[]> {
		return (await this.db.opsAlert.findMany({ where: { ...LIVE, resolvedAt: null }, orderBy: { openedAt: "desc" } })).map(toAlert);
	}

	public async open(breach: Breach, now: EpochMs): Promise<OpsAlert> {
		return toAlert(
			await this.db.opsAlert.create({
				data: {
					subjectKind: breach.subjectKind,
					subjectId: breach.subjectId.slice(0, ALERT_SUBJECT_MAX_LENGTH),
					subjectName: breach.subjectName.slice(0, ALERT_SUBJECT_MAX_LENGTH),
					rule: breach.rule,
					openedAt: BigInt(now),
					thresholdValue: breach.threshold,
					peakValue: breach.value,
					lastValue: breach.value,
					message: breach.message.slice(0, ALERT_MESSAGE_MAX_LENGTH),
				},
			}),
		);
	}

	public async update(alertId: string, values: { readonly lastValue: number | null; readonly peakValue: number | null }): Promise<void> {
		await this.db.opsAlert.update({ where: { id: alertId }, data: { lastValue: values.lastValue, peakValue: values.peakValue } });
	}

	public async resolve(alertId: string, now: EpochMs): Promise<OpsAlert> {
		return toAlert(await this.db.opsAlert.update({ where: { id: alertId }, data: { resolvedAt: BigInt(now) } }));
	}

	public async markNotified(alertId: string, kind: "open" | "resolve", now: EpochMs): Promise<void> {
		await this.db.opsAlert.update({ where: { id: alertId }, data: kind === "open" ? { openNotifiedAt: BigInt(now) } : { resolveNotifiedAt: BigInt(now) } });
	}
}

/**
 * Who the operations alerts go to: active, not deleted, never a load-test user, and either flagged
 * `isSuperAdmin` or holding a platform role of the admin panel (SuperAdmin, Admin, Platform Developer —
 * a platform role is a role with no tenant, still live).
 */
export class PrismaOpsAlertRecipientsReader implements OpsAlertRecipientsReader {
	public constructor(private readonly db: Db) {}

	public async alertRecipients(): Promise<readonly OpsAlertRecipient[]> {
		const rows = await this.db.user.findMany({
			where: {
				isActive: true,
				isLoadTestUser: false,
				...LIVE,
				OR: [{ isSuperAdmin: true }, { userRoles: { some: { ...LIVE, role: { name: { in: [...ADMIN_PANEL_ROLE_NAMES] }, tenantId: null, ...LIVE } } } }],
			},
			select: { id: true, email: true },
			orderBy: { email: "asc" },
		});
		return rows.map((row): OpsAlertRecipient => ({ userId: row.id, email: row.email }));
	}
}
