import { DatabaseError } from "pg";
import { describe, expect, it } from "vitest";

import { advisoryLockKey, PostgresIdempotencyKeyLocks, type IdempotencyLockLog, type IdempotencyLockPool, type IdempotencyLockSession } from "../postgres-key-locks";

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
	public readonly values: (readonly (string | number)[] | undefined)[] = [];
	public readonly releases: (boolean | undefined)[] = [];

	public constructor(private readonly _answers: readonly (Error | null)[]) {}

	public query(text: string, values?: readonly (string | number)[]): Promise<object> {
		const answer = this._answers.at(this.statements.length) ?? null;
		this.statements.push(text);
		this.values.push(values);
		return answer === null ? Promise.resolve({ rows: [] }) : Promise.reject(answer);
	}

	public release(destroy?: boolean): void {
		this.releases.push(destroy);
	}
}

class RecordingLog implements IdempotencyLockLog {
	public readonly entries: object[] = [];

	public warn(entry: object): void {
		this.entries.push(entry);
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

function locksOn(session: ScriptedSession, log: IdempotencyLockLog = new RecordingLog()): PostgresIdempotencyKeyLocks {
	return new PostgresIdempotencyKeyLocks(poolOf(session), log);
}

describe("PostgresIdempotencyKeyLocks", () => {
	it("takes the advisory lock under the wait as lock_timeout, then unlocks and returns the session once", async () => {
		const session = new ScriptedSession([]);

		const outcome = await locksOn(session).acquire(KEY, WAIT_MS);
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
		const [timeout, lockKey] = session.values;
		expect(timeout).toStrictEqual(["250ms"]);
		expect(lockKey).toStrictEqual(advisoryLockKey(KEY));
		expect(session.releases).toStrictEqual([undefined]);
	});

	it("times out when the lock wait hits lock_timeout, returning the reset session, or dropping one that cannot reset", async () => {
		const resettable = new ScriptedSession([null, databaseError(LOCK_TIMEOUT_SQLSTATE)]);
		const broken = new ScriptedSession([null, databaseError(LOCK_TIMEOUT_SQLSTATE), new Error("connection reset")]);

		await expect(locksOn(resettable).acquire(KEY, WAIT_MS)).resolves.toStrictEqual({ kind: "timed_out" });
		await expect(locksOn(broken).acquire(KEY, WAIT_MS)).resolves.toStrictEqual({ kind: "timed_out" });

		expect(resettable.releases).toStrictEqual([undefined]);
		expect(broken.releases).toStrictEqual([true]);
	});

	it("drops the session and fails on any other error while locking", async () => {
		const otherDatabaseError = new ScriptedSession([null, databaseError("57P01")]);
		const networkError = new ScriptedSession([new Error("connection reset")]);

		await expect(locksOn(otherDatabaseError).acquire(KEY, WAIT_MS)).rejects.toThrow("statement failed");
		await expect(locksOn(networkError).acquire(KEY, WAIT_MS)).rejects.toThrow("connection reset");

		expect(otherDatabaseError.releases).toStrictEqual([true]);
		expect(networkError.releases).toStrictEqual([true]);
	});

	it("drops a locked session whose lock_timeout cannot be reset (which frees the lock) and fails", async () => {
		const session = new ScriptedSession([null, null, new Error("connection reset")]);

		await expect(locksOn(session).acquire(KEY, WAIT_MS)).rejects.toThrow("connection reset");

		expect(session.releases).toStrictEqual([true]);
	});

	it("drops the session when the unlock fails, logging it", async () => {
		const log = new RecordingLog();
		const session = new ScriptedSession([null, null, null, new Error("connection reset")]);
		const outcome = await locksOn(session, log).acquire(KEY, WAIT_MS);
		if (outcome.kind !== "locked") {
			throw new Error(`expected the lock, got ${outcome.kind}`);
		}

		await outcome.lock.release();

		expect(session.releases).toStrictEqual([true]);
		expect(log.entries).toStrictEqual([expect.objectContaining({ event: "idempotency.unlock_failed", error: "connection reset" })]);
	});

	it("ends its pool on close, and derives one advisory key per (scope, key)", async () => {
		const pool = poolOf(new ScriptedSession([]));

		await new PostgresIdempotencyKeyLocks(pool, new RecordingLog()).close();

		expect(pool.ended).toBe(true);
		expect(advisoryLockKey(KEY)).toStrictEqual(advisoryLockKey({ ...KEY }));
		expect(advisoryLockKey(KEY)).not.toStrictEqual(advisoryLockKey({ ...KEY, idempotencyKey: "key-00000002" }));
	});
});
