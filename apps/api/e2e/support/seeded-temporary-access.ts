// The seed's temporary access (ADR 067) runs out a fixed time after the seed ran: the KL cashier's analytics grant
// after 48 hours, their reward share after a week. Every e2e worker database is a copy of the development database,
// so how long ago someone last seeded it decided whether the specs that rely on that access passed. A spec that
// needs it renews it in its own copy, measured from now, exactly as a fresh seed would write it. The source
// database is never touched (e2e/global-setup-e2e.ts only copies it).
import type { Pool } from "pg";

import { deterministicUuid } from "../../prisma/seed/deterministic-uuid";
import { SEED_HOUR_MS, TEMPORARY_GRANT_HOURS, TEMPORARY_SHARE_HOURS } from "../../prisma/seed/tenant-access-durations";
import { TENANT_SEED_IDS } from "../../prisma/seed/tenant-seed-ids";

/** The cashier's grant to read analytics, back in force (a lapsed grant may have been retired by the expiry job). */
const RENEW_TEMPORARY_GRANT_SQL = `
	UPDATE public."UserPermission" AS granted
	SET "expiresAt" = $1, "isDeleted" = false, "deletedAt" = NULL, "deletedBy" = NULL
	FROM public."Permission" AS permission, public."Membership" AS membership
	WHERE granted."permissionId" = permission.id
		AND permission.resource = 'ANALYTICS' AND permission.action = 'READ' AND permission.scope = 'GLOBAL'
		AND membership.id = $2 AND granted."userId" = membership."userId" AND granted."tenantId" = $3`;

const RENEW_TEMPORARY_SHARE_SQL = `
	UPDATE public."ResourceAcl"
	SET "expiresAt" = $1, "isDeleted" = false, "deletedAt" = NULL, "deletedBy" = NULL
	WHERE id = $2`;

/** Each statement renews exactly one seeded row; any other count means the seed changed under the specs. */
const ONE_ROW = 1;

/** Puts the seed's temporary grant and share back in force from `nowMs`, in the worker's own database copy. */
export async function renewSeededTemporaryAccess(pool: Pool, nowMs: number): Promise<void> {
	const grant = await pool.query(RENEW_TEMPORARY_GRANT_SQL, [
		String(nowMs + TEMPORARY_GRANT_HOURS * SEED_HOUR_MS),
		TENANT_SEED_IDS.klCashierMembership,
		TENANT_SEED_IDS.klTenant,
	]);
	const share = await pool.query(RENEW_TEMPORARY_SHARE_SQL, [String(nowMs + TEMPORARY_SHARE_HOURS * SEED_HOUR_MS), deterministicUuid("tenant-share", "kl-cashier:reward")]);
	if (grant.rowCount !== ONE_ROW || share.rowCount !== ONE_ROW) {
		throw new Error(`Expected the seed's one temporary grant and one temporary share; renewed ${String(grant.rowCount)} and ${String(share.rowCount)}.`);
	}
}
