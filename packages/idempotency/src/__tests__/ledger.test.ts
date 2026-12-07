import type { JsonObject } from "@kit/core/contracts";
import { describe, expect, it } from "vitest";

import { IdempotencyKeyReusedError, IdempotencyRequestInProgressError } from "../errors";
import {
	IdempotencyLedger,
	type IdempotencyKeyLock,
	type IdempotencyKeyLockOutcome,
	type IdempotencyKeyLocks,
	type IdempotencyLease,
	type IdempotencyRecordKey,
	type IdempotencyRecordSnapshot,
	type IdempotencyRecordStatus,
	type IdempotencyRecordStore,
	type IdempotencyTiming,
} from "../ledger";

const TIMING: IdempotencyTiming = { duplicateWaitMs: 5_000, inProgressLeaseMs: 60_000, retentionMs: 86_400_000 };
const SCOPE = "http:user:u-1|org:-:loc:-|POST /things";
const KEY = "key-00000001";
const HASH = "hash-a";
const START = 1_000_000;

interface StoredRecord {
	requestHash: string;
	token: string;
	status: IdempotencyRecordStatus;
	responseBody: JsonObject | null;
	expiresAtEpochMs: number;
}

/** A record store in memory with the same conditional-statement semantics as the SQL one. */
class InMemoryRecordStore implements IdempotencyRecordStore {
	public readonly rows: Map<string, StoredRecord> = new Map<string, StoredRecord>();
	/** Test hooks: force a statement's answer to play a lost race. */
	public loseNextInsert = false;
	public vanishOnFind = false;
	public loseTakeover = false;

	public tryAcquire(key: IdempotencyRecordKey, lease: IdempotencyLease, leaseExpiresAtEpochMs: number): Promise<boolean> {
		if (this.loseNextInsert || this.rows.has(this.idOf(key))) {
			this.loseNextInsert = false;
			return Promise.resolve(false);
		}
		this.rows.set(this.idOf(key), { requestHash: lease.requestHash, token: lease.token, status: "IN_PROGRESS", responseBody: null, expiresAtEpochMs: leaseExpiresAtEpochMs });
		return Promise.resolve(true);
	}

	public find(key: IdempotencyRecordKey): Promise<IdempotencyRecordSnapshot | null> {
		const row = this.vanishOnFind ? undefined : this.rows.get(this.idOf(key));
		return Promise.resolve(
			row === undefined ? null : { requestHash: row.requestHash, status: row.status, responseBody: row.responseBody, expiresAtEpochMs: row.expiresAtEpochMs },
		);
	}

	public takeOverExpired(key: IdempotencyRecordKey, lease: IdempotencyLease, leaseExpiresAtEpochMs: number): Promise<boolean> {
		if (this.loseTakeover) {
			return Promise.resolve(false);
		}
		this.rows.set(this.idOf(key), { requestHash: lease.requestHash, token: lease.token, status: "IN_PROGRESS", responseBody: null, expiresAtEpochMs: leaseExpiresAtEpochMs });
		return Promise.resolve(true);
	}

	public complete(key: IdempotencyRecordKey, lease: IdempotencyLease, responseBody: JsonObject, retainUntilEpochMs: number, nowEpochMs: number): Promise<boolean> {
		const row = this.rows.get(this.idOf(key));
		if (row?.token !== lease.token || row.status !== "IN_PROGRESS" || row.expiresAtEpochMs <= nowEpochMs) {
			return Promise.resolve(false);
		}
		this.rows.set(this.idOf(key), { ...row, status: "COMPLETED", responseBody, expiresAtEpochMs: retainUntilEpochMs });
		return Promise.resolve(true);
	}

	public release(key: IdempotencyRecordKey, lease: IdempotencyLease, nowEpochMs: number): Promise<boolean> {
		const row = this.rows.get(this.idOf(key));
		if (row?.token !== lease.token || row.status !== "IN_PROGRESS") {
			return Promise.resolve(false);
		}
		this.rows.set(this.idOf(key), { ...row, expiresAtEpochMs: nowEpochMs });
		return Promise.resolve(true);
	}

	private idOf(key: IdempotencyRecordKey): string {
		return `${key.scope}|${key.idempotencyKey}`;
	}
}

/** Locks that grant (or time out) at once and count releases. */
class CountingLocks implements IdempotencyKeyLocks {
	public released = 0;
	public waits: number[] = [];

	public constructor(private readonly _timeOut = false) {}

	public acquire(_key: IdempotencyRecordKey, waitMs: number): Promise<IdempotencyKeyLockOutcome> {
		this.waits.push(waitMs);
		if (this._timeOut) {
			return Promise.resolve({ kind: "timed_out" });
		}
		const lock: IdempotencyKeyLock = {
			release: (): Promise<void> => {
				this.released += 1;
				return Promise.resolve();
			},
		};
		return Promise.resolve({ kind: "locked", lock });
	}
}

interface Harness {
	readonly ledger: IdempotencyLedger;
	readonly records: InMemoryRecordStore;
	readonly locks: CountingLocks;
	readonly clock: { now: number };
}

function harness(timeOut = false): Harness {
	const records = new InMemoryRecordStore();
	const locks = new CountingLocks(timeOut);
	const clock = { now: START };
	let tokens = 0;
	const ledger = new IdempotencyLedger({
		records,
		locks,
		timing: TIMING,
		now: (): number => clock.now,
		newToken: (): string => {
			tokens += 1;
			return `token-${String(tokens)}`;
		},
	});
	return { ledger, records, locks, clock };
}

async function acquire(ledger: IdempotencyLedger, hash: string = HASH): Promise<Extract<Awaited<ReturnType<IdempotencyLedger["begin"]>>, { kind: "acquired" }>> {
	const result = await ledger.begin(SCOPE, KEY, hash);
	if (result.kind !== "acquired") {
		throw new Error(`expected to acquire, got ${result.kind}`);
	}
	return result;
}

describe("IdempotencyLedger", () => {
	it("acquires a free key under the lock with a lease, then stores the response and replays it to an identical request", async () => {
		const { ledger, records, locks } = harness();

		const first = await acquire(ledger);
		expect(locks.waits).toStrictEqual([TIMING.duplicateWaitMs]);
		expect(first.lease).toMatchObject({ token: "token-1", requestHash: HASH });
		await expect(ledger.complete(SCOPE, KEY, first.lease, null)).resolves.toBe("stored");
		expect(records.rows.get(`${SCOPE}|${KEY}`)?.expiresAtEpochMs).toBe(START + TIMING.retentionMs);

		await expect(ledger.begin(SCOPE, KEY, HASH)).resolves.toStrictEqual({ kind: "replay", responseBody: null });
		expect(locks.released).toBe(2);
	});

	it("refuses a key reused with a different request, and an identical one whose holder is still in progress", async () => {
		const { ledger, locks } = harness();
		await acquire(ledger);

		await expect(ledger.begin(SCOPE, KEY, "hash-b")).rejects.toThrow(IdempotencyKeyReusedError);
		await expect(ledger.begin(SCOPE, KEY, HASH)).rejects.toThrow(IdempotencyRequestInProgressError);
		expect(locks.released).toBe(2);
	});

	it("answers in progress when the key lock stays held past the wait", async () => {
		const { ledger } = harness(true);

		await expect(ledger.begin(SCOPE, KEY, HASH)).rejects.toThrow(IdempotencyRequestInProgressError);
	});

	it("takes an expired record over in place, or answers in progress when another request took it first", async () => {
		const taken = harness();
		await acquire(taken.ledger);
		taken.clock.now += TIMING.inProgressLeaseMs;
		const successor = await acquire(taken.ledger, "hash-b");
		expect(successor.lease.token).toBe("token-2");

		const lost = harness();
		await acquire(lost.ledger);
		lost.clock.now += TIMING.inProgressLeaseMs;
		lost.records.loseTakeover = true;
		await expect(lost.ledger.begin(SCOPE, KEY, HASH)).rejects.toThrow(IdempotencyRequestInProgressError);
	});

	it("retries the insert once when a purge removed the record between insert and read", async () => {
		const retried = harness();
		retried.records.loseNextInsert = true;
		retried.records.vanishOnFind = true;
		await expect(retried.ledger.begin(SCOPE, KEY, HASH)).resolves.toMatchObject({ kind: "acquired" });

		const raced = harness();
		await acquire(raced.ledger);
		raced.records.vanishOnFind = true;
		await expect(raced.ledger.begin(SCOPE, KEY, HASH)).rejects.toThrow(IdempotencyRequestInProgressError);
	});

	it("reports a lost lease on complete, frees the key on release, and releases the lock either way", async () => {
		const { ledger, clock, locks } = harness();
		const held = await acquire(ledger);
		clock.now += TIMING.inProgressLeaseMs;
		await expect(ledger.complete(SCOPE, KEY, held.lease, { ok: true })).resolves.toBe("lease_lost");

		clock.now += 1;
		const next = await acquire(ledger);
		await expect(ledger.release(SCOPE, KEY, next.lease)).resolves.toBe(true);
		await expect(ledger.begin(SCOPE, KEY, "hash-b")).resolves.toMatchObject({ kind: "acquired" });
		expect(locks.released).toBe(2);
	});
});
