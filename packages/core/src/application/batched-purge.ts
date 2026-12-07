// ============================================
// application/batched-purge.ts — bounded, time-boxed retention deletes
// ============================================
// Shared by every retention job (idempotency ledger, outbox, analytics inbox) so each one deletes in small
// transactions and gives up after a time budget instead of holding locks or a connection for an unbounded time. The
// caller owns the SQL; this only owns the loop.
//
// Design: Template method as a function (the loop is fixed; the batch delete is the caller's strategy — OCP), clock
// injected (DIP, testable).

/** Batch size and time budget for one retention run. */
export interface BatchedPurgePolicy {
	/** Maximum rows deleted per batch (one short transaction each). */
	readonly batchSize: number;
	/** Wall-clock budget for one run. No new batch starts once it is spent; the next run continues. */
	readonly timeBudgetMs: number;
}

/** Why a run stopped: nothing left to delete, or the time budget ran out (a backlog remains). */
export type BatchedPurgeStopReason = "drained" | "time_budget";

/** What one run did. */
export interface BatchedPurgeResult {
	readonly deleted: number;
	readonly batches: number;
	readonly durationMs: number;
	readonly stoppedBy: BatchedPurgeStopReason;
}

/** Deletes up to `batchSize` rows and returns how many it deleted. */
export type PurgeBatch = (batchSize: number) => Promise<number>;

/**
 * Runs `deleteBatch` until a batch deletes fewer than `batchSize` rows (drained) or `timeBudgetMs` has elapsed (checked
 * before every batch after the first, so one run always makes progress). Errors propagate unchanged — the scheduler
 * retries the whole run, and every batch is idempotent.
 *
 * **How to use:** `await purgeInBatches((size) => repository.deleteExpired(cutoff, size), { batchSize: 500, timeBudgetMs: 60_000 }, Date.now)`.
 * **Where to use:** every scheduled retention job.
 * **Design:** see the file header; refuses an invalid policy up front (fail fast).
 */
export async function purgeInBatches(deleteBatch: PurgeBatch, policy: BatchedPurgePolicy, nowMs: () => number): Promise<BatchedPurgeResult> {
	assertValidPolicy(policy);

	const startedAt: number = nowMs();
	let deleted = 0;
	let batches = 0;

	for (;;) {
		if (batches > 0 && nowMs() - startedAt >= policy.timeBudgetMs) {
			return { deleted, batches, durationMs: nowMs() - startedAt, stoppedBy: "time_budget" };
		}

		const count: number = await deleteBatch(policy.batchSize);
		deleted += count;
		batches += 1;

		if (count < policy.batchSize) {
			return { deleted, batches, durationMs: nowMs() - startedAt, stoppedBy: "drained" };
		}
	}
}

/**
 * A positive whole batch size and a non-negative whole time budget.
 *
 * **Design:** guard clause (a zero batch size would loop forever).
 */
function assertValidPolicy(policy: BatchedPurgePolicy): void {
	if (!Number.isSafeInteger(policy.batchSize) || policy.batchSize < 1) {
		throw new RangeError(`batchSize must be a positive integer (got ${String(policy.batchSize)})`);
	}
	if (!Number.isSafeInteger(policy.timeBudgetMs) || policy.timeBudgetMs < 0) {
		throw new RangeError(`timeBudgetMs must be a non-negative integer (got ${String(policy.timeBudgetMs)})`);
	}
}
