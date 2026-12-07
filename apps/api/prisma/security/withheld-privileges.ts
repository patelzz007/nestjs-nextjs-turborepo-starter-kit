/**
 * Table privileges WITHHELD from `app_runtime` — the single declared list.
 *
 * The generated `05-grants.sql` grants SELECT/INSERT/UPDATE/DELETE on EVERY
 * table to `app_runtime` (so tables created by later migrations work), which
 * would silently undo any per-table REVOKE written earlier.
 * Instead, every table that must stay append-only (audit trails) or
 * never-deleted (soft-delete-only data, ended sessions) is declared HERE.
 * `prisma/security/apply.ts` appends the generated REVOKEs to the grants file in
 * the SAME transaction (no window where the privilege is back), then verifies
 * against the live catalog that the role really lacks each privilege.
 * The keys are type-checked Prisma model names: a typo does not compile.
 *
 * Adding a table is a one-line change here — never hand-write REVOKEs.
 */

import {
	buildWithheldPrivilegeRevocationSql as buildRevocationSql,
	findHandWrittenRevokes,
	listWithheldPrivileges as listDeclaredWithheldPrivileges,
	type WithheldPrivilege,
	type WithheldPrivilegeEntry,
} from "@kit/rls";
import { ACCOUNT_ERASURE_WITHHELD_PRIVILEGES } from "@kit/privacy";

import type { TableName } from "./table-types";

/** The application role the blanket grant targets. */
export const APP_RUNTIME_ROLE = "app_runtime";

const APPEND_ONLY: readonly WithheldPrivilege[] = ["UPDATE", "DELETE"];
const NEVER_DELETED: readonly WithheldPrivilege[] = ["DELETE"];

/** The tables whose privileges are withheld (any Prisma model; the rest keep the blanket grant). */
export type WithheldPrivileges = Readonly<Partial<Record<TableName, readonly WithheldPrivilege[]>>>;

export const APP_RUNTIME_WITHHELD_PRIVILEGES: WithheldPrivileges = {
	// ── Append-only audit trails (rules/10 → "Storage and immutability") ──
	AuditLog: APPEND_ONLY,
	DataChangeLog: APPEND_ONLY,
	// ── The change trail's per-group index: upserted by its trigger, never deleted (the trail is append-only) ──
	DataChangeGroup: NEVER_DELETED,
	ImpersonationAuditLog: APPEND_ONLY,
	MfaRecoveryAuditLog: APPEND_ONLY,
	// ── Audit-record retention (ADR 078): the run log is append-only; a legal hold is lifted, never deleted ──
	RetentionRun: APPEND_ONLY,
	// ── Backup restore drills (enhancement 2.6): one row per drill, the evidence restores work ──
	OpsRestoreDrill: APPEND_ONLY,
	// ── The public status page (enhancement 4.5): an update, once posted to customers, is never changed ──
	StatusIncidentUpdate: APPEND_ONLY,
	AuditLegalHold: NEVER_DELETED,
	// ── Account erasure (ADR 077): the request is the evidence; it ends as CANCELLED or COMPLETED, never deleted ──
	// @kit/privacy's table travels with its withheld privileges (packages plan R5).
	AccountErasure: ACCOUNT_ERASURE_WITHHELD_PRIVILEGES,
	// ── Proof of marketing consent (ADR 070): a withdrawal is a new row, never an edit ──
	MarketingConsent: APPEND_ONLY,
	// ── Never deleted: ended via `endedAt`, kept as forensic record ──
	ImpersonationSession: NEVER_DELETED,
	// ── Geo reference data: soft-deleted, never hard-deleted ──
	Region: NEVER_DELETED,
	Subregion: NEVER_DELETED,
	Country: NEVER_DELETED,
	State: NEVER_DELETED,
	City: NEVER_DELETED,
	// ── Kanban board: soft-deleted, never hard-deleted ──
	KanbanColumn: NEVER_DELETED,
	KanbanPlanningColumn: NEVER_DELETED,
	KanbanExecutionColumn: NEVER_DELETED,
	KanbanLevelCounter: NEVER_DELETED,
	KanbanConversionStage: NEVER_DELETED,
	KanbanTask: NEVER_DELETED,
	KanbanTaskComment: NEVER_DELETED,
	KanbanTaskAttachment: NEVER_DELETED,
	KanbanChecklistItem: NEVER_DELETED,
	KanbanTaskWatcher: NEVER_DELETED,
	KanbanTaskLink: NEVER_DELETED,
	KanbanTaskActivity: NEVER_DELETED,
	// ── A person's preferences: "Reset to default" soft-deletes ──
	UserPreference: NEVER_DELETED,
	// ── Payments (ADR 020): a payment is a financial record (soft delete only); its history is append-only ──
	PaymentIntent: NEVER_DELETED,
	PaymentEvent: APPEND_ONLY,
};

/** The declared entries in a stable (alphabetical) order. */
export function listWithheldPrivileges(
	declared: Readonly<Record<string, readonly WithheldPrivilege[] | undefined>> = APP_RUNTIME_WITHHELD_PRIVILEGES,
): WithheldPrivilegeEntry[] {
	return listDeclaredWithheldPrivileges(declared);
}

/** The REVOKE statements for `entries`, appended after the blanket grant (`@kit/rls` refuses anything unsafe). */
export function buildWithheldPrivilegeRevocationSql(entries: readonly WithheldPrivilegeEntry[], role: string = APP_RUNTIME_ROLE): string {
	return buildRevocationSql(entries, { role, source: "prisma/security/withheld-privileges.ts (APP_RUNTIME_WITHHELD_PRIVILEGES)" });
}

/**
 * Hand-written `REVOKE … ON TABLE … FROM app_runtime` statements in the RLS SQL. The blanket grant always undoes
 * them, so they give a false sense of protection — the table belongs in {@link APP_RUNTIME_WITHHELD_PRIVILEGES}.
 */
export function findHandWrittenAppRuntimeRevokes(rlsSqlWithoutComments: string): string[] {
	return findHandWrittenRevokes(rlsSqlWithoutComments, APP_RUNTIME_ROLE);
}
