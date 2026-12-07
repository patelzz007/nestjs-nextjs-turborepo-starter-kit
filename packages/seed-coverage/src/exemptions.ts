// ============================================
// exemptions.ts — the only shape a seed-coverage exception may take
// ============================================
// After seeding, every table holds rows, every nullable column holds a real value somewhere, and every enum value
// appears in its column. An exemption is a deliberate, reviewed exception with a written reason — "we did not seed it"
// is never one. The auditor fails on a stale entry too (unknown table or column, or a gap the seed now fills), so a
// product's list can only shrink back to what is still true.
//
// Design: Value object as a discriminated union (each kind says exactly what it covers), validated at runtime (the
// list is code, but a reason must still be a sentence a reviewer can judge).

import { z } from "zod";

/** A reason must be a real sentence a reviewer can judge, not a placeholder like "n/a". */
export const MIN_EXEMPTION_REASON_LENGTH = 40;

const ExemptionReasonSchema = z.string().trim().min(MIN_EXEMPTION_REASON_LENGTH);
/** A Postgres table/column name as the catalog reports it. */
const IdentifierSchema = z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/);

/**
 * One exception:
 * - `empty-table` — a table no correct seeded database fills;
 * - `null-column` — a nullable column no correct row ever sets;
 * - `never-soft-deleted` — a table whose rows nothing ever soft-deletes, so its soft-delete columns stay NULL (the
 *   product names those columns: the auditor's `softDeleteColumns` option);
 * - `enum-value` — an enum value no correct seeded row holds in that column (e.g. a transient state a job clears in
 *   the same transaction).
 */
export const SeedCoverageExemptionSchema = z.discriminatedUnion("kind", [
	z.object({ kind: z.literal("empty-table"), table: IdentifierSchema, reason: ExemptionReasonSchema }),
	z.object({ kind: z.literal("null-column"), table: IdentifierSchema, column: IdentifierSchema, reason: ExemptionReasonSchema }),
	z.object({ kind: z.literal("never-soft-deleted"), table: IdentifierSchema, reason: ExemptionReasonSchema }),
	z.object({ kind: z.literal("enum-value"), table: IdentifierSchema, column: IdentifierSchema, value: IdentifierSchema, reason: ExemptionReasonSchema }),
]);

/** One seed-coverage exception. */
export type SeedCoverageExemption = z.infer<typeof SeedCoverageExemptionSchema>;
