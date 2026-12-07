// ============================================
// prisma/seed/write-batches.ts — bounded concurrent seed writes (plan item P-06 fix)
// ============================================
// The 10× volume first wrote each 1,000-row chunk as ONE `$transaction` of upserts. Prisma caps a transaction at
// 5 s, so under any load (a busy laptop, a shared CI runner) the chunk expired and the seed failed (P2028). The
// writes never needed to be atomic: every one is an idempotent upsert and a re-run converges. So they now run a few
// at a time on their own, which is as fast and has no time limit to hit.

/** Writes in flight at once: enough to keep the connection pool busy, few enough not to queue far behind it. */
export const SEED_WRITE_CONCURRENCY = 25;

/**
 * Runs `write` for every row, `concurrency` at a time (each batch finishes before the next starts), outside any
 * transaction, and returns how many rows were written.
 *
 * **How to use:** `await writeInBatches(rows, (row) => prisma.product.upsert({ … }))`.
 * **Where to use:** seed modules that write many independent, idempotent rows (upserts on a stable id).
 * **Design:** SRP — one rule (bounded concurrency); the caller injects the write (Strategy/DIP), so any model works.
 */
export async function writeInBatches<TRow, TResult>(
	rows: readonly TRow[],
	write: (row: TRow) => Promise<TResult>,
	concurrency: number = SEED_WRITE_CONCURRENCY,
): Promise<number> {
	if (!Number.isInteger(concurrency) || concurrency < 1) {
		throw new RangeError(`writeInBatches: concurrency must be a positive integer, got ${String(concurrency)}`);
	}
	let written = 0;
	for (let start = 0; start < rows.length; start += concurrency) {
		const results = await Promise.all(rows.slice(start, start + concurrency).map(write));
		written += results.length;
	}
	return written;
}
