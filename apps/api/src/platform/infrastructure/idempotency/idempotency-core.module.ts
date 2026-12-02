import { Module } from "@nestjs/common";

import { IDEMPOTENCY_KEY_LOCKS } from "./idempotency-key-locks";
import { IdempotencyLedgerService } from "./idempotency-ledger.service";
import { IdempotencyRecordRepository } from "./idempotency-record.repository";
import { IdempotencyRetentionService } from "./idempotency-retention.service";
import { IDEMPOTENCY_LOCK_POOL, idempotencyLockPool, PostgresIdempotencyKeyLocks } from "./postgres-idempotency-key-locks";
import { TypedConfigService } from "../../../config/typed-config.service";

/** The ledger, its repository, the key locks and the retention service — each declared exactly once, here. */
@Module({
	providers: [
		IdempotencyRecordRepository,
		{ provide: IDEMPOTENCY_LOCK_POOL, useFactory: idempotencyLockPool, inject: [TypedConfigService] },
		PostgresIdempotencyKeyLocks,
		{ provide: IDEMPOTENCY_KEY_LOCKS, useExisting: PostgresIdempotencyKeyLocks },
		IdempotencyLedgerService,
		IdempotencyRetentionService,
	],
	exports: [IdempotencyRecordRepository, IdempotencyLedgerService, IdempotencyRetentionService],
})
export class IdempotencyCoreModule {}
