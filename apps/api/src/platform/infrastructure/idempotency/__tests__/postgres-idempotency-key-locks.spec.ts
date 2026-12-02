import { Logger } from "@nestjs/common";
import { DatabaseError } from "pg";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createTestTypedConfig } from "../../../../../e2e/support/test-api-env";
import { idempotencyLockPool, PostgresIdempotencyKeyLocks, type IdempotencyLockPool, type IdempotencyLockSession } from "../postgres-idempotency-key-locks";

const KEY = { scope: "http:user:user-1|org:-:loc:-|POST /things", idempotencyKey: "key-00000001" };
const WAIT_MS = 250;
const LOCK_TIMEOUT_SQLSTATE = "55P03";

/** A database error with `code` (what `pg` raises for a failed statement). */
function databaseError(code: string): DatabaseError {
	const error = new DatabaseError("statement failed", 0, "error");
	error.code = code;
	return error;
}

/** One pooled session that answers each statement in turn (an Error rejects it) and records how it was returned. */
class ScriptedSession implements IdempotencyLockSession {
	public readonly statements: string[] = [];
	public readonly releases: (boolean | undefined)[] = [];

	public constructor(private readonly answers: readonly (Error | null)[]) {}

	public query(text: string): Promise<object> {
		const answer = this.answers.at(this.statements.length) ?? null;
		this.statements.push(text);
		return answer === null ? Promise.resolve({ rows: [] }) : Promise.reject(answer);
	}

	public release(destroy?: boolean): void {
		this.releases.push(destroy);
	}
}

function poolOf(session: ScriptedSession): IdempotencyLockPool & { ended: boolean } {
	return {
		ended: false,
		connect: (): Promise<IdempotencyLockSession> => Promise.resolve(session),
		end(): Promise<void> {
			this.ended = true;
			return Promise.resolve();
		},
	};
}

afterEach(() => {
	vi.restoreAllMocks();
});

describe("PostgresIdempotencyKeyLocks", () => {
	it("takes the advisory lock under the wait as lock_timeout, then unlocks and returns the session once", async () => {
		const session = new ScriptedSession([]);
		const locks = new PostgresIdempotencyKeyLocks(poolOf(session));

		const outcome = await locks.acquire(KEY, WAIT_MS);
		if (outcome.kind !== "locked") {
			throw new Error(`expected the lock, got ${outcome.kind}`);
		}
		await outcome.lock.release();
		await outcome.lock.release();

		expect(session.statements).toStrictEqual([
			"SELECT set_config('lock_timeout', $1, false)",
			"SELECT pg_advisory_lock($1, $2)",
			"RESET lock_timeout",
			"SELECT pg_advisory_unlock($1, $2)",
		]);
		expect(session.releases).toStrictEqual([undefined]);
	});

	it("times out when the lock wait hits lock_timeout, returning the reset session, or dropping one that cannot reset", async () => {
		const resettable = new ScriptedSession([null, databaseError(LOCK_TIMEOUT_SQLSTATE)]);
		const broken = new ScriptedSession([null, databaseError(LOCK_TIMEOUT_SQLSTATE), new Error("connection reset")]);

		await expect(new PostgresIdempotencyKeyLocks(poolOf(resettable)).acquire(KEY, WAIT_MS)).resolves.toStrictEqual({ kind: "timed_out" });
		await expect(new PostgresIdempotencyKeyLocks(poolOf(broken)).acquire(KEY, WAIT_MS)).resolves.toStrictEqual({ kind: "timed_out" });

		expect(resettable.releases).toStrictEqual([undefined]);
		expect(broken.releases).toStrictEqual([true]);
	});

	it("drops the session and fails on any other error while locking", async () => {
		const otherDatabaseError = new ScriptedSession([null, databaseError("57P01")]);
		const networkError = new ScriptedSession([new Error("connection reset")]);

		await expect(new PostgresIdempotencyKeyLocks(poolOf(otherDatabaseError)).acquire(KEY, WAIT_MS)).rejects.toThrow("statement failed");
		await expect(new PostgresIdempotencyKeyLocks(poolOf(networkError)).acquire(KEY, WAIT_MS)).rejects.toThrow("connection reset");

		expect(otherDatabaseError.releases).toStrictEqual([true]);
		expect(networkError.releases).toStrictEqual([true]);
	});

	it("drops a locked session whose lock_timeout cannot be reset (which frees the lock) and fails", async () => {
		const session = new ScriptedSession([null, null, new Error("connection reset")]);

		await expect(new PostgresIdempotencyKeyLocks(poolOf(session)).acquire(KEY, WAIT_MS)).rejects.toThrow("connection reset");

		expect(session.releases).toStrictEqual([true]);
	});

	it("drops the session when the unlock fails, logging it", async () => {
		const warn = vi.spyOn(Logger.prototype, "warn").mockImplementation((): void => undefined);
		const session = new ScriptedSession([null, null, null, new Error("connection reset")]);
		const outcome = await new PostgresIdempotencyKeyLocks(poolOf(session)).acquire(KEY, WAIT_MS);
		if (outcome.kind !== "locked") {
			throw new Error(`expected the lock, got ${outcome.kind}`);
		}

		await outcome.lock.release();

		expect(session.releases).toStrictEqual([true]);
		const [firstCall = []] = warn.mock.calls;
		const [logged] = firstCall;
		expect(logged).toMatchObject({ event: "idempotency.unlock_failed", error: "connection reset" });
	});

	it("ends its pool at shutdown, and derives the same advisory key for the same scope and key", async () => {
		const first = new ScriptedSession([]);
		const second = new ScriptedSession([]);
		const pool = poolOf(first);
		const locks = new PostgresIdempotencyKeyLocks(pool);
		const recorded: (readonly (string | number)[] | undefined)[] = [];
		vi.spyOn(first, "query").mockImplementation((_text: string, values?: readonly (string | number)[]): Promise<object> => {
			recorded.push(values);
			return Promise.resolve({ rows: [] });
		});
		vi.spyOn(second, "query").mockImplementation((_text: string, values?: readonly (string | number)[]): Promise<object> => {
			recorded.push(values);
			return Promise.resolve({ rows: [] });
		});

		await locks.acquire(KEY, WAIT_MS);
		await new PostgresIdempotencyKeyLocks(poolOf(second)).acquire(KEY, WAIT_MS);
		await locks.onApplicationShutdown();

		const [, firstLock, , , secondLock] = recorded;
		expect(firstLock).toStrictEqual(secondLock);
		expect(pool.ended).toBe(true);
	});

	it("builds its own session pool from the configuration without connecting", async () => {
		const pool = idempotencyLockPool(createTestTypedConfig());

		await expect(pool.end()).resolves.toBeUndefined();
	});
});
