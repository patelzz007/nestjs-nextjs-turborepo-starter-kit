import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { TENANT_SEED_IDS } from "../prisma/seed/tenants";
import { getApiConfig } from "../src/config/api-config";
import { TWO_TENANT_FIXTURE } from "./support/two-tenant-fixture";

const DATABASE_URL: string = getApiConfig().database.url;
const MS_PER_DAY = 86_400_000;
/** Owner-requested deletion keeps a tenant recoverable this long (`TenantLifecycleService`). */
const DELETION_GRACE_DAYS = 30;

/**
 * The review / lifecycle states `pnpm db:seed` leaves behind obey the same invariants the services
 * write them with (`prisma/seed/tenant-review-states.ts`, `tenant-encryption.ts`): a reviewed request
 * names its reviewer, a pending-deletion tenant carries its grace deadline, and a re-wrapped data key
 * is stamped and audited.
 */
describe("Seeded review and lifecycle states (integration)", () => {
	let pool: Pool;

	beforeAll(() => {
		pool = new Pool({ connectionString: DATABASE_URL });
	});

	afterAll(async () => {
		await pool.end();
	});

	it("names the reviewer and review time of every reviewed access request, and creates the membership of an approved one", async () => {
		const reviewed = await pool.query<{ status: string; reviewedById: string | null; reviewedAt: string | null; membershipId: string | null }>(
			`SELECT r.status, r."reviewedById" AS "reviewedById", r."reviewedAt"::text AS "reviewedAt", m.id AS "membershipId"
			   FROM public."TenantAccessRequest" r
			   LEFT JOIN public."Membership" m
			     ON m."tenantId" = r."tenantId" AND m."userId" = r."userId" AND m."isDeleted" = false
			  WHERE r.status <> 'PENDING' AND NOT (r."tenantId" = ANY ($1::text[]))`,
			// The seed's requests only: another spec on this worker's database may have written the two-tenant fixture's.
			[[TWO_TENANT_FIXTURE.tenantA, TWO_TENANT_FIXTURE.tenantB, TWO_TENANT_FIXTURE.tenantS]],
		);
		expect(reviewed.rows.map((row) => row.status).sort()).toEqual(["APPROVED", "REJECTED"]);
		for (const row of reviewed.rows) {
			expect(row.reviewedById).not.toBeNull();
			expect(row.reviewedAt).not.toBeNull();
			expect(row.membershipId !== null).toBe(row.status === "APPROVED");
		}
	});

	it("gives every rejected store request a reason and a reviewer", async () => {
		const rejected = await pool.query<{ rejectionReason: string | null; reviewedByUserId: string | null }>(
			`SELECT "rejectionReason" AS "rejectionReason", "reviewedByUserId" AS "reviewedByUserId" FROM public."Location" WHERE status = 'REJECTED'`,
		);
		expect(rejected.rows.length).toBeGreaterThan(0);
		for (const row of rejected.rows) {
			expect(row.rejectionReason).not.toBeNull();
			expect(row.reviewedByUserId).not.toBeNull();
		}
	});

	it("keeps the deletion grace window on a PENDING_DELETION tenant and soft-deletes a DELETED one with its memberships", async () => {
		const pending = await pool.query<{ requestedAt: string; graceEndsAt: string; isDeleted: boolean }>(
			`SELECT e."createdAt"::text AS "requestedAt", o."deletionGraceEndsAt"::text AS "graceEndsAt", o."isDeleted" AS "isDeleted"
			   FROM public."Tenant" o
			   JOIN public."TenantLifecycleEvent" e ON e."tenantId" = o.id AND e."toState" = 'PENDING_DELETION'
			  WHERE o."lifecycleState" = 'PENDING_DELETION'`,
		);
		expect(pending.rows.length).toBeGreaterThan(0);
		for (const row of pending.rows) {
			expect(Number(row.graceEndsAt) - Number(row.requestedAt)).toBe(DELETION_GRACE_DAYS * MS_PER_DAY);
			expect(row.isDeleted).toBe(false);
		}

		const deleted = await pool.query<{ isDeleted: boolean; deletedAt: string | null; liveMemberships: string; graceEndsAt: string }>(
			`SELECT o."isDeleted" AS "isDeleted", o."deletedAt"::text AS "deletedAt", o."deletionGraceEndsAt"::text AS "graceEndsAt",
			        (SELECT count(*) FROM public."Membership" m WHERE m."tenantId" = o.id AND m."isDeleted" = false)::text AS "liveMemberships"
			   FROM public."Tenant" o
			  WHERE o."lifecycleState" = 'DELETED'`,
		);
		expect(deleted.rows.length).toBeGreaterThan(0);
		for (const row of deleted.rows) {
			expect(row.isDeleted).toBe(true);
			expect(Number(row.deletedAt)).toBeGreaterThanOrEqual(Number(row.graceEndsAt));
			expect(row.liveMemberships).toBe("0");
		}
	});

	it("keeps both demo merchants ACTIVE next to the tenants of the deletion flow", async () => {
		const active = await pool.query<{ id: string }>('SELECT id FROM public."Tenant" WHERE "lifecycleState" = \'ACTIVE\' AND "isDeleted" = false');
		const ids = active.rows.map((row) => row.id);
		expect(ids).toContain(TENANT_SEED_IDS.klTenant);
		expect(ids).toContain(TENANT_SEED_IDS.mlkTenant);
	});

	it("stamps and audits a re-wrapped tenant data key", async () => {
		const rotated = await pool.query<{ id: string; kmsKeyId: string; audits: string }>(
			`SELECT k.id, k."kmsKeyId" AS "kmsKeyId",
			        (SELECT count(*) FROM public."TenantAuditLog" a
			          WHERE a."resourceId" = k.id::text AND a.action = 'encryption.tenant_key.rewrapped' AND a.metadata ->> 'fromKmsKeyId' = 'local:pilot')::text AS audits
			   FROM public."TenantEncryptionKey" k WHERE k."rotatedAt" IS NOT NULL`,
		);
		expect(rotated.rows.length).toBeGreaterThan(0);
		for (const row of rotated.rows) {
			expect(row.kmsKeyId).not.toBe("local:pilot");
			expect(row.audits).toBe("1");
		}
	});

	it("records kernel decision audits with the full request context", async () => {
		const row = await pool.query<{ ipAddress: string | null; userAgent: string | null; requestId: string | null; durationMs: number | null }>(
			`SELECT "ipAddress" AS "ipAddress", "userAgent" AS "userAgent", "requestId" AS "requestId", "durationMs" AS "durationMs" FROM public."AuthorizationAudit" WHERE "locationId" IS NOT NULL`,
		);
		expect(row.rows.length).toBeGreaterThan(0);
		for (const audit of row.rows) {
			expect(audit.ipAddress).not.toBeNull();
			expect(audit.userAgent).not.toBeNull();
			expect(audit.requestId).not.toBeNull();
			expect(audit.durationMs).not.toBeNull();
		}
	});
});
