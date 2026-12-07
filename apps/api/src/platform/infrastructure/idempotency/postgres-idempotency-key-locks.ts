import { Inject, Injectable, Logger, type OnApplicationShutdown } from "@nestjs/common";
import { PostgresIdempotencyKeyLocks, type IdempotencyLockPool } from "@kit/idempotency";
import { Pool } from "pg";

import { TypedConfigService } from "../../../config/typed-config.service";
import { IDEMPOTENCY_DUPLICATE_WAIT_MS, IDEMPOTENCY_LOCK_APPLICATION_NAME, IDEMPOTENCY_LOCK_POOL_MAX } from "./idempotency.constants";

/** Injection token of the lock pool ({@link idempotencyLockPool}). */
export const IDEMPOTENCY_LOCK_POOL: unique symbol = Symbol("IDEMPOTENCY_LOCK_POOL");

/**
 * The dedicated lock pool, because a held lock pins its connection for the length of the handler: the request pool
 * must never be starved by waiting duplicates. Opens no connection until the first lock.
 */
export function idempotencyLockPool(config: Pick<TypedConfigService, "database">): IdempotencyLockPool {
	return new Pool({
		// A session advisory lock is held across statements: it needs a real session, never a transaction pooler.
		connectionString: config.database.sessionUrl,
		max: IDEMPOTENCY_LOCK_POOL_MAX,
		connectionTimeoutMillis: IDEMPOTENCY_DUPLICATE_WAIT_MS,
		idleTimeoutMillis: config.database.idleTimeoutMs,
		allowExitOnIdle: config.database.allowExitOnIdle,
		application_name: IDEMPOTENCY_LOCK_APPLICATION_NAME,
	});
}

/**
 * @kit/idempotency's Postgres advisory locks (ADR 061) over {@link idempotencyLockPool}, logging through Nest and
 * closing the pool with the application.
 *
 * **How to use:** provided by `IdempotencyCoreModule` as `IDEMPOTENCY_KEY_LOCKS`; tests build it over a scratch pool.
 * **Where to use:** the idempotency ledger only.
 * **Design:** Inheritance for lifecycle wiring (LSP: a drop-in for the kit class), DIP (the pool is injected).
 */
@Injectable()
export class PooledIdempotencyKeyLocks extends PostgresIdempotencyKeyLocks implements OnApplicationShutdown {
	public constructor(@Inject(IDEMPOTENCY_LOCK_POOL) pool: IdempotencyLockPool) {
		super(pool, new Logger(PooledIdempotencyKeyLocks.name));
	}

	/**
	 * Ends the lock pool once the HTTP server has closed, so no in-flight request loses its lock (ADR 095).
	 *
	 * **Design:** Nest lifecycle hook (template method of `OnApplicationShutdown`).
	 */
	public async onApplicationShutdown(): Promise<void> {
		await this.close();
	}
}
