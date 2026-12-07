import { randomUUID } from "node:crypto";

import { Inject, Injectable } from "@nestjs/common";
import { IdempotencyLedger, type IdempotencyKeyLocks, type IdempotencyRecordStore } from "@kit/idempotency";
import { nowEpochMs } from "@workspace/shared";

import { IDEMPOTENCY_KEY_LOCKS } from "./idempotency-key-locks";
import { IdempotencyRecordRepository } from "./idempotency-record.repository";
import { IDEMPOTENCY_DUPLICATE_WAIT_MS, IDEMPOTENCY_IN_PROGRESS_LEASE_MS, IDEMPOTENCY_RETENTION_MS } from "./idempotency.constants";

/**
 * The idempotency ledger for `@Idempotent()` endpoints: @kit/idempotency's state machine (ADR 061, and
 * docs/technical/api/routes.md → "Idempotency") over this API's Prisma record store and Postgres key locks, with its
 * timings (5 s duplicate wait, 60 s lease, 24 h replay).
 */
@Injectable()
export class IdempotencyLedgerService extends IdempotencyLedger {
	public constructor(@Inject(IdempotencyRecordRepository) records: IdempotencyRecordStore, @Inject(IDEMPOTENCY_KEY_LOCKS) locks: IdempotencyKeyLocks) {
		super({
			records,
			locks,
			timing: { duplicateWaitMs: IDEMPOTENCY_DUPLICATE_WAIT_MS, inProgressLeaseMs: IDEMPOTENCY_IN_PROGRESS_LEASE_MS, retentionMs: IDEMPOTENCY_RETENTION_MS },
			now: nowEpochMs,
			newToken: randomUUID,
		});
	}
}
