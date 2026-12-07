// ============================================
// outbox-retention.ts — keeps the outbox table bounded
// ============================================
// Deletes PUBLISHED rows past one window and dead-lettered (FAILED) rows past a longer one; PENDING rows are never
// deleted — they are undelivered events. Every batch is a conditional delete of settled rows, so running twice (or
// concurrently) only finds less to delete.
//
// Design: Strategy for the delete (`OutboxRetentionStore` — the product owns the SQL), the loop is `purgeInBatches`
// (@kit/core), windows and clock injected (DIP).

import { purgeInBatches, type BatchedPurgePolicy, type BatchedPurgeResult } from "@kit/core";

import type { OutboxLogEntry, OutboxLogSink } from "./outbox-ports";

/** Settled outbox states the retention job deletes. */
export type SettledOutboxStatus = "PUBLISHED" | "FAILED";

/** The product's delete of settled rows. */
export interface OutboxRetentionStore {
	/** Deletes up to `batchSize` rows in `status` that settled before `cutoffEpochMs`, oldest first; returns how many. */
	deleteSettledBefore(status: SettledOutboxStatus, cutoffEpochMs: number, batchSize: number): Promise<number>;
}

/** How long each settled state is kept, and how one run is bounded. */
export interface OutboxRetentionPolicy {
	readonly publishedRetentionMs: number;
	readonly deadLetterRetentionMs: number;
	readonly purge: BatchedPurgePolicy;
}

/** Outcome of purging one settled status. */
export interface OutboxStatusPurgeSummary extends BatchedPurgeResult {
	/** Rows that settled before this instant were eligible. */
	readonly cutoffEpochMs: number;
}

/** Outcome of one retention run — also the structured `outbox.retention_summary` log line. */
export interface OutboxRetentionSummary {
	readonly published: OutboxStatusPurgeSummary;
	readonly deadLettered: OutboxStatusPurgeSummary;
}

/**
 * One status's summary as flat log fields (`<prefix>Deleted`, `<prefix>Batches`, …), since a log entry holds scalars.
 *
 * **Design:** Mapper (keeps every field of the nested summary).
 */
function flatPurgeFields(prefix: string, summary: OutboxStatusPurgeSummary): OutboxLogEntry {
	return {
		[`${prefix}Deleted`]: summary.deleted,
		[`${prefix}Batches`]: summary.batches,
		[`${prefix}DurationMs`]: summary.durationMs,
		[`${prefix}StoppedBy`]: summary.stoppedBy,
		[`${prefix}CutoffEpochMs`]: summary.cutoffEpochMs,
	};
}

/** What {@link OutboxRetention} needs. */
export interface OutboxRetentionDependencies {
	readonly store: OutboxRetentionStore;
	readonly policy: OutboxRetentionPolicy;
	readonly logger: Pick<OutboxLogSink, "log" | "warn">;
	readonly now: () => number;
}

/**
 * One retention run over both settled states.
 *
 * **How to use:** `new OutboxRetention({ store, policy, logger, now }).purgeSettled()` on a schedule.
 * **Where to use:** the product's retention job (hourly is typical).
 * **Design:** see the file header; warns (not errors) when a run hits its time budget or deletes a dead letter.
 */
export class OutboxRetention {
	private readonly _deps: OutboxRetentionDependencies;

	/**
	 * **How to use:** see the class example.
	 * **Where to use:** the product's retention wiring.
	 * **Design:** constructor injection.
	 */
	public constructor(deps: OutboxRetentionDependencies) {
		this._deps = deps;
	}

	/**
	 * Purges published rows, then dead letters, and logs the summary.
	 *
	 * **How to use:** `const summary = await retention.purgeSettled()`.
	 * **Where to use:** one scheduler tick.
	 * **Design:** a time-budget stop means the table grows faster than one run drains it, and a deleted dead letter is
	 * an event nobody replayed in time — both are worth a look, so both warn.
	 */
	public async purgeSettled(): Promise<OutboxRetentionSummary> {
		const { policy, logger } = this._deps;
		const published = await this.purgeStatus("PUBLISHED", policy.publishedRetentionMs);
		const deadLettered = await this.purgeStatus("FAILED", policy.deadLetterRetentionMs);
		const summary: OutboxRetentionSummary = { published, deadLettered };
		const entry = { event: "outbox.retention_summary", ...flatPurgeFields("published", published), ...flatPurgeFields("deadLettered", deadLettered) };
		if (published.stoppedBy === "time_budget" || deadLettered.stoppedBy === "time_budget" || deadLettered.deleted > 0) {
			logger.warn(entry);
		} else {
			logger.log(entry);
		}
		return summary;
	}

	/**
	 * **Design:** one status, batched until drained or out of time.
	 */
	private async purgeStatus(status: SettledOutboxStatus, retentionMs: number): Promise<OutboxStatusPurgeSummary> {
		const { store, policy, now } = this._deps;
		const cutoffEpochMs: number = now() - retentionMs;
		const result: BatchedPurgeResult = await purgeInBatches(
			(batchSize: number): Promise<number> => store.deleteSettledBefore(status, cutoffEpochMs, batchSize),
			policy.purge,
			now,
		);
		return { ...result, cutoffEpochMs };
	}
}
