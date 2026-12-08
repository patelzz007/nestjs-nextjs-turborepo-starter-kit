// ============================================
// infrastructure/persistence/ops-row-mapping.ts — the conversions every operations repository shares
// ============================================
// Split out of the 992-line `prisma-operations.repositories.ts` (plan item A-12): each aggregate's repository now has
// its own file, and the row ⇄ contract conversions they all use live here once.
//
// Design patterns:
//   - Data Mapper helpers: rows carry BigInt epochs and byte counts; the shared contracts carry numbers and branded
//     `EpochMs`. Every conversion is a small pure function (SRP), reused by every repository (DRY).

import type { Prisma } from "@prisma/client";
import { epochMs, type EpochMs } from "@workspace/shared";

/** The client a repository runs on: the unit of work's transaction, or a read executor's. It never opens one. */
export type Db = Prisma.TransactionClient;

/** The soft-delete filter every read applies (live rows only). */
export const LIVE = { isDeleted: false };

/** A BigInt epoch column as `EpochMs`. */
export function epoch(value: bigint): EpochMs {
	return epochMs(Number(value));
}

/** A nullable BigInt epoch column as `EpochMs | null`. */
export function epochOrNull(value: bigint | null): EpochMs | null {
	return value === null ? null : epoch(value);
}

/** A nullable BigInt count column as a number. */
export function numberOrNull(value: bigint | null): number | null {
	return value === null ? null : Number(value);
}

/** A measured number written to a BigInt column (rounded: byte counts and seconds are whole). */
export function whole(value: number): bigint {
	return BigInt(Math.round(value));
}

/** {@link whole} for a nullable value. */
export function nullableWhole(value: number | null): bigint | null {
	return value === null ? null : whole(value);
}

/**
 * Groups `items` by `keyOf`, keeping each group in input order.
 *
 * **Where to use:** turning one ordered query's rows into per-subject series (servers, dependencies).
 * **Performance:** each group is appended to in place, so the cost is linear in `items`. Until 2026-12-08 every
 * item rebuilt its group with a spread, which is quadratic: a year of hourly points per server is ~8,760 rows.
 * **Principle:** single responsibility — the one group-by every history read uses.
 */
export function groupBy<Key, Item>(items: readonly Item[], keyOf: (item: Item) => Key): Map<Key, Item[]> {
	const groups = new Map<Key, Item[]>();
	for (const item of items) {
		const key: Key = keyOf(item);
		const group = groups.get(key);
		if (group === undefined) {
			groups.set(key, [item]);
		} else {
			group.push(item);
		}
	}
	return groups;
}
