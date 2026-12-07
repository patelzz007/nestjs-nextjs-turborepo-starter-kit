import { createHash } from "node:crypto";

import { caughtErrorLogFields } from "@kit/core";
import { CaughtValueSchema } from "@kit/core/contracts";
import { DatabaseError } from "pg";

import type { IdempotencyKeyLock, IdempotencyKeyLockOutcome, IdempotencyKeyLocks, IdempotencyRecordKey } from "./ledger";

/** SQLSTATE `lock_not_available`: the lock wait hit `lock_timeout`. */
const LOCK_NOT_AVAILABLE = "55P03";

/** The advisory-lock key is two int4 halves of a SHA-256 of the (scope, key) pair. */
const LOCK_KEY_HIGH_OFFSET = 0;
const LOCK_KEY_LOW_OFFSET = 4;

/** Separates scope and key in the hashed lock name (neither can contain a NUL). */
const LOCK_NAME_SEPARATOR = "\u0000";

/**
 * The two int4 halves `pg_advisory_lock(int4, int4)` takes for one (scope, key).
 *
 * **How to use:** `const [high, low] = advisoryLockKey({ scope, idempotencyKey })`.
 * **Where to use:** the advisory-lock adapter and its tests.
 * **Design:** pure, collision-resistant derivation (SHA-256, NUL-separated parts).
 */
export function advisoryLockKey(key: IdempotencyRecordKey): [number, number] {
	const digest: Buffer = createHash("sha256").update(`${key.scope}${LOCK_NAME_SEPARATOR}${key.idempotencyKey}`).digest();
	return [digest.readInt32BE(LOCK_KEY_HIGH_OFFSET), digest.readInt32BE(LOCK_KEY_LOW_OFFSET)];
}

/** One pooled session of the lock pool: the statements the locks run, and its return (`true`: drop the session). */
export interface IdempotencyLockSession {
	query(text: string, values?: readonly (string | number)[]): Promise<object>;
	release(destroy?: boolean): void;
}

/**
 * The part of a `pg` pool the locks use. Give the locks a DEDICATED pool on a real session (never a transaction
 * pooler): a held lock pins its connection for the length of the handler, and must never starve the request pool.
 */
export interface IdempotencyLockPool {
	connect(): Promise<IdempotencyLockSession>;
	end(): Promise<void>;
}

/** Where a failed unlock is reported (the session is dropped, which frees the lock). */
export interface IdempotencyLockLog {
	warn(entry: object): void;
}

/**
 * {@link IdempotencyKeyLocks} on Postgres session-level advisory locks. The wait is `pg_advisory_lock` under
 * `lock_timeout` — Postgres wakes the waiter the moment the holder unlocks (or its session ends, e.g. the process
 * crashed), so a duplicate issues exactly one lock statement however long it waits.
 *
 * **How to use:** `new PostgresIdempotencyKeyLocks(new Pool({ connectionString: sessionUrl, max: 8 }), logger)`, handed to the ledger.
 * **Where to use:** the product's idempotency module (one dedicated session pool).
 * **Design:** Adapter implementing the `IdempotencyKeyLocks` port (Postgres does the waiting: no polling).
 */
export class PostgresIdempotencyKeyLocks implements IdempotencyKeyLocks {
	private readonly _pool: IdempotencyLockPool;
	private readonly _log: IdempotencyLockLog;

	/**
	 * Binds the locks to a dedicated session pool and a log.
	 *
	 * **How to use:** see the class.
	 * **Where to use:** the composition root.
	 * **Design:** constructor injection.
	 */
	public constructor(pool: IdempotencyLockPool, log: IdempotencyLockLog) {
		this._pool = pool;
		this._log = log;
	}

	/**
	 * Waits up to `waitMs` for the key's lock: `locked` with a release handle, or `timed_out`.
	 *
	 * **How to use:** `const outcome = await locks.acquire(key, 5_000)` (the ledger does this).
	 * **Where to use:** through the `IdempotencyKeyLocks` port.
	 * **Design:** port implementation (a session that fails mid-way is dropped, freeing the lock).
	 */
	public async acquire(key: IdempotencyRecordKey, waitMs: number): Promise<IdempotencyKeyLockOutcome> {
		const [high, low] = advisoryLockKey(key);
		const client: IdempotencyLockSession = await this._pool.connect();
		try {
			await client.query("SELECT set_config('lock_timeout', $1, false)", [`${String(waitMs)}ms`]);
			await client.query("SELECT pg_advisory_lock($1, $2)", [high, low]);
		} catch (error) {
			if (error instanceof DatabaseError && error.code === LOCK_NOT_AVAILABLE) {
				await this.returnClient(client);
				return { kind: "timed_out" };
			}
			client.release(true);
			throw error;
		}
		try {
			await client.query("RESET lock_timeout");
		} catch (error) {
			// The lock is held but the session is unusable: drop it (which frees the lock) and fail this request.
			client.release(true);
			throw error;
		}
		return { kind: "locked", lock: this.heldLock(client, high, low) };
	}

	/**
	 * Ends the lock pool. Call it once the HTTP server has closed, so no in-flight request loses its lock.
	 *
	 * **How to use:** `await locks.close()`.
	 * **Where to use:** the product's shutdown hook, after the HTTP server closed.
	 * **Design:** lifecycle method (ordered shutdown).
	 */
	public async close(): Promise<void> {
		await this._pool.end();
	}

	/**
	 * The release handle of a held lock; releasing twice is a no-op, a failed unlock drops the session.
	 *
	 * **Design:** private factory of an idempotent release closure.
	 */
	private heldLock(client: IdempotencyLockSession, high: number, low: number): IdempotencyKeyLock {
		let released = false;
		return {
			release: async (): Promise<void> => {
				if (released) {
					return;
				}
				released = true;
				try {
					await client.query("SELECT pg_advisory_unlock($1, $2)", [high, low]);
					client.release();
				} catch (error) {
					// Ending the session frees every lock it holds.
					this._log.warn({ event: "idempotency.unlock_failed", ...caughtErrorLogFields(CaughtValueSchema.safeParse(error).data) });
					client.release(true);
				}
			},
		};
	}

	/**
	 * Back to the pool with the default `lock_timeout`; a session that cannot reset is dropped.
	 *
	 * **Design:** private cleanup step (no session returns with a stale setting).
	 */
	private async returnClient(client: IdempotencyLockSession): Promise<void> {
		try {
			await client.query("RESET lock_timeout");
			client.release();
		} catch {
			client.release(true);
		}
	}
}
