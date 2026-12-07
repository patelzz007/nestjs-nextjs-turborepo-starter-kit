import { Logger } from "@nestjs/common";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createTestTypedConfig } from "../../../../../e2e/support/test-api-env";
import type { IdempotencyLockPool, IdempotencyLockSession } from "@kit/idempotency";

import { idempotencyLockPool, PooledIdempotencyKeyLocks } from "../postgres-idempotency-key-locks";

// The lock statements, timeouts and unlock failures are @kit/idempotency's (tested there); this covers the binding.

const KEY = { scope: "http:user:user-1|org:-:loc:-|POST /things", idempotencyKey: "key-00000001" };

afterEach(() => {
	vi.restoreAllMocks();
});

/** A pool whose one session fails its unlock, so the binding's logger is what reports it. */
function poolWithFailingUnlock(): IdempotencyLockPool & { ended: boolean } {
	let statements = 0;
	const session: IdempotencyLockSession = {
		query: (): Promise<object> => {
			statements += 1;
			const UNLOCK_STATEMENT = 4;
			return statements === UNLOCK_STATEMENT ? Promise.reject(new Error("connection reset")) : Promise.resolve({ rows: [] });
		},
		release: (): void => undefined,
	};
	return {
		ended: false,
		connect: (): Promise<IdempotencyLockSession> => Promise.resolve(session),
		end(): Promise<void> {
			this.ended = true;
			return Promise.resolve();
		},
	};
}

describe("PooledIdempotencyKeyLocks (API binding)", () => {
	it("reports a failed unlock through the Nest logger, and ends its pool at application shutdown", async () => {
		const warn = vi.spyOn(Logger.prototype, "warn").mockImplementation((): void => undefined);
		const pool = poolWithFailingUnlock();
		const locks = new PooledIdempotencyKeyLocks(pool);

		const outcome = await locks.acquire(KEY, 250);
		if (outcome.kind !== "locked") {
			throw new Error(`expected the lock, got ${outcome.kind}`);
		}
		await outcome.lock.release();
		await locks.onApplicationShutdown();

		const [firstCall = []] = warn.mock.calls;
		const [logged] = firstCall;
		expect(logged).toMatchObject({ event: "idempotency.unlock_failed", error: "connection reset" });
		expect(pool.ended).toBe(true);
	});

	it("builds its own session pool from the configuration without connecting", async () => {
		const pool = idempotencyLockPool(createTestTypedConfig());

		await expect(pool.end()).resolves.toBeUndefined();
	});
});
