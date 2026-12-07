// ============================================
// platform/infrastructure/outbox/outbox-retention.service.ts — keeps `OutboxEvent` bounded
// ============================================
// The retention run is `@kit/outbox`'s (`OutboxRetention`); this is the API's binding: its windows (7 days published,
// 30 days dead-lettered), its batch / time budget and its Prisma delete. Driven hourly by the `outbox.retention`
// BullMQ scheduler (`OutboxRetentionProcessor`).
//
// Design: Adapter (Nest provider over the kit class — DIP: the processor depends on `purgeSettled` only).

import { OutboxRetention, type OutboxRetentionPolicy, type OutboxRetentionSummary } from "@kit/outbox";
import { Inject, Injectable, Logger } from "@nestjs/common";
import { nowEpochMs, type BatchedPurgePolicy } from "@workspace/shared";

import { OUTBOX_DEAD_LETTER_RETENTION_MS, OUTBOX_PUBLISHED_RETENTION_MS, OUTBOX_PURGE_BATCH_SIZE, OUTBOX_PURGE_TIME_BUDGET_MS } from "./outbox-retention.constants";
import { OutboxRetentionRepository } from "./outbox-retention.repository";

/** Batching for one retention pass (bounded transactions, bounded run time). */
export const OUTBOX_PURGE_POLICY: BatchedPurgePolicy = {
	batchSize: OUTBOX_PURGE_BATCH_SIZE,
	timeBudgetMs: OUTBOX_PURGE_TIME_BUDGET_MS,
};

/** The API's retention windows and batching. */
export const OUTBOX_RETENTION_POLICY: OutboxRetentionPolicy = {
	publishedRetentionMs: OUTBOX_PUBLISHED_RETENTION_MS,
	deadLetterRetentionMs: OUTBOX_DEAD_LETTER_RETENTION_MS,
	purge: OUTBOX_PURGE_POLICY,
};

/**
 * Deletes PUBLISHED rows older than 7 days and dead-lettered (FAILED) rows older than 30 days; PENDING rows are never
 * deleted. Safe to run twice or concurrently.
 *
 * **How to use:** `await service.purgeSettled()`.
 * **Where to use:** `OutboxRetentionProcessor`, one call per scheduler tick.
 * **Design:** see the file header.
 */
@Injectable()
export class OutboxRetentionService {
	private readonly retention: OutboxRetention;

	/**
	 * **How to use:** provided by Nest.
	 * **Where to use:** the outbox retention module.
	 * **Design:** builds the kit run over the injected repository.
	 */
	public constructor(@Inject(OutboxRetentionRepository) rows: Pick<OutboxRetentionRepository, "deleteSettledBefore">) {
		this.retention = new OutboxRetention({ store: rows, policy: OUTBOX_RETENTION_POLICY, logger: new Logger(OutboxRetentionService.name), now: nowEpochMs });
	}

	/**
	 * One retention run.
	 *
	 * **How to use:** `await service.purgeSettled()`.
	 * **Where to use:** the processor.
	 * **Design:** delegates to the kit.
	 */
	public purgeSettled(): Promise<OutboxRetentionSummary> {
		return this.retention.purgeSettled();
	}
}
