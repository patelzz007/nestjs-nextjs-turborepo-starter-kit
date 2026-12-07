import { IDEMPOTENCY_HTTP_PORTS, IDEMPOTENCY_LEDGER } from "@kit/idempotency/nest";
import { Module } from "@nestjs/common";

import { IDEMPOTENCY_KEY_LOCKS } from "./idempotency-key-locks";
import { apiIdempotencyHttpPorts } from "./idempotency-http.ports";
import { IdempotencyLedgerService } from "./idempotency-ledger.service";
import { IdempotencyRecordRepository } from "./idempotency-record.repository";
import { IdempotencyRetentionService } from "./idempotency-retention.service";
import { IDEMPOTENCY_LOCK_POOL, idempotencyLockPool, PooledIdempotencyKeyLocks } from "./postgres-idempotency-key-locks";
import { TypedConfigService } from "../../../config/typed-config.service";
import { RequestContextService } from "../context/request-context";

/**
 * The ledger, its repository, the key locks, the retention service and the two ports `@kit/idempotency/nest`'s
 * interceptor injects — each declared exactly once, here.
 */
@Module({
	providers: [
		IdempotencyRecordRepository,
		{ provide: IDEMPOTENCY_LOCK_POOL, useFactory: idempotencyLockPool, inject: [TypedConfigService] },
		PooledIdempotencyKeyLocks,
		{ provide: IDEMPOTENCY_KEY_LOCKS, useExisting: PooledIdempotencyKeyLocks },
		IdempotencyLedgerService,
		{ provide: IDEMPOTENCY_LEDGER, useExisting: IdempotencyLedgerService },
		{ provide: IDEMPOTENCY_HTTP_PORTS, useFactory: apiIdempotencyHttpPorts, inject: [RequestContextService] },
		IdempotencyRetentionService,
	],
	exports: [IdempotencyRecordRepository, IdempotencyLedgerService, IdempotencyRetentionService, IDEMPOTENCY_LEDGER, IDEMPOTENCY_HTTP_PORTS],
})
export class IdempotencyCoreModule {}
