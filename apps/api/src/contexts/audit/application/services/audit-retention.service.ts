import { Inject, Injectable } from "@nestjs/common";
import { CaughtValueSchema, caughtValueMessage } from "@workspace/shared";

import { CLOCK, type Clock } from "@kit/core";
import type { ActorContext } from "../../../../platform/application/actor-context";
import { RECORD_RETENTION_MS } from "../../../../platform/domain/record-retention";
import { AUDIT_RETENTION, AUDIT_RETENTION_TARGETS, type AuditRetentionPort, type AuditRetentionRunRecord, type AuditRetentionTarget } from "../ports/audit-retention.port";

/** Rows removed per transaction: small enough that no single transaction holds a large delete (ADR 078). */
export const AUDIT_RETENTION_BATCH_SIZE = 5_000;

/** `RetentionRun.failureReason` is `VarChar(500)`. */
const FAILURE_REASON_MAX_LENGTH = 500;

/**
 * The audit record retention (ADR 078): remove audit records past the ten-year retention, skipping legal holds.
 *
 * What: for each audit table, count what is past the cutoff and what legal holds keep, then (unless `dryRun`) delete
 * in batches until a batch comes back short, and record the run, failed or not. The cutoff comes from the clock and
 * the platform retention only, never from a caller; the database checks it again. A rerun after a crash continues.
 * How to use: `const runs = await retention.purgeExpired(actor, false)`.
 * Where to use: the weekly `AuditRecordRetentionCron` (through `SystemCommandDispatcher.run`, so the run is audited).
 * Principles: single responsibility (the retention algorithm; the SQL is the `AuditRetentionPort` adapter's);
 * dependency inversion (store and clock are injected); it replaces a command handler that only the command bus
 * reached (architecture simplification, step 6).
 */
@Injectable()
export class AuditRetentionService {
	/**
	 * @param retention - Counts, deletes and records, per audit table.
	 * @param clock - Sets the cutoff and times each run.
	 */
	public constructor(
		@Inject(AUDIT_RETENTION) private readonly retention: AuditRetentionPort,
		@Inject(CLOCK) private readonly clock: Clock,
	) {}

	/**
	 * One retention run over every audit table, in order.
	 *
	 * @param actor - The cron's system actor (the allowlisted retention operation).
	 * @param dryRun - Only count what would be removed.
	 * @returns One recorded run per table.
	 */
	public async purgeExpired(actor: ActorContext, dryRun: boolean): Promise<readonly AuditRetentionRunRecord[]> {
		const runs: AuditRetentionRunRecord[] = [];
		for (const target of AUDIT_RETENTION_TARGETS) {
			runs.push(await this.runTarget(actor, dryRun, target));
		}
		return runs;
	}

	/**
	 * One table's run: count, delete in batches (or only count), then record the run; a failure is recorded with its
	 * reason, never thrown, so the next table still runs.
	 */
	private async runTarget(actor: ActorContext, dryRun: boolean, target: AuditRetentionTarget): Promise<AuditRetentionRunRecord> {
		const startedAt = this.clock.now();
		const cutoff = startedAt - RECORD_RETENTION_MS;
		let deleted = 0;
		let held = 0;
		let run: AuditRetentionRunRecord;
		try {
			const counted = await this.retention.count(actor, target, cutoff);
			held = counted.held;
			if (dryRun) {
				deleted = counted.eligible;
			} else {
				let removed = AUDIT_RETENTION_BATCH_SIZE;
				while (removed === AUDIT_RETENTION_BATCH_SIZE) {
					removed = await this.retention.purgeBatch(actor, target, cutoff, AUDIT_RETENTION_BATCH_SIZE);
					deleted += removed;
				}
			}
			run = { target, cutoff, dryRun, deletedCount: deleted, heldBackCount: held, startedAt, finishedAt: this.clock.now(), outcome: "COMPLETED", failureReason: null };
		} catch (error) {
			const reason = caughtValueMessage(CaughtValueSchema.safeParse(error).data);
			run = {
				target,
				cutoff,
				dryRun,
				deletedCount: deleted,
				heldBackCount: held,
				startedAt,
				finishedAt: this.clock.now(),
				outcome: "FAILED",
				failureReason: reason.slice(0, FAILURE_REASON_MAX_LENGTH),
			};
		}
		await this.retention.recordRun(actor, run);
		return run;
	}
}
