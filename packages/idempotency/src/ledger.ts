import { JsonValueSchema, type JsonObject, type JsonValue } from "@kit/core/contracts";
import { z } from "zod";

import { IdempotencyKeyReusedError, IdempotencyRequestInProgressError } from "./errors";

/** Identifies one key inside one scope. */
export interface IdempotencyRecordKey {
	readonly scope: string;
	readonly idempotencyKey: string;
}

/** A record's state: a request holds it, or its response is stored for replay. */
export type IdempotencyRecordStatus = "IN_PROGRESS" | "COMPLETED";

/** Persistence-agnostic view of one idempotency record. */
export interface IdempotencyRecordSnapshot {
	readonly requestHash: string;
	readonly status: IdempotencyRecordStatus;
	/** Stored response (null while IN_PROGRESS). */
	readonly responseBody: JsonValue | null;
	readonly expiresAtEpochMs: number;
}

/**
 * The lease one request holds on a key: its fencing token and the request fingerprint it acquired the key with.
 * `complete` / `release` only succeed for the CURRENT holder, so a request whose lease expired (and was taken over
 * by a retry) can never overwrite or free its successor's record.
 */
export interface IdempotencyLease {
	readonly token: string;
	readonly requestHash: string;
}

/**
 * Where records live. Every method is one atomic statement; the conditional ones report whether they applied.
 * Requests never delete rows: an expired row is taken over in place.
 */
export interface IdempotencyRecordStore {
	/** Insert an IN_PROGRESS row owned by `lease`; `false` when the (scope, key) row already exists. */
	tryAcquire(key: IdempotencyRecordKey, lease: IdempotencyLease, leaseExpiresAtEpochMs: number, nowEpochMs: number): Promise<boolean>;
	find(key: IdempotencyRecordKey): Promise<IdempotencyRecordSnapshot | null>;
	/** Claim an EXPIRED row for `lease` (of two concurrent takeovers exactly one applies). */
	takeOverExpired(key: IdempotencyRecordKey, lease: IdempotencyLease, leaseExpiresAtEpochMs: number, nowEpochMs: number): Promise<boolean>;
	/** Store the response, only while `lease` is the live, IN_PROGRESS holder. */
	complete(key: IdempotencyRecordKey, lease: IdempotencyLease, responseBody: JsonObject, retainUntilEpochMs: number, nowEpochMs: number): Promise<boolean>;
	/** Expire the row now, only for the current IN_PROGRESS holder. */
	release(key: IdempotencyRecordKey, lease: IdempotencyLease, nowEpochMs: number): Promise<boolean>;
}

/** A held key lock. `release` never throws: a lock that cannot be released cleanly is dropped with its session. */
export interface IdempotencyKeyLock {
	release(): Promise<void>;
}

/** Outcome of {@link IdempotencyKeyLocks.acquire}. */
export type IdempotencyKeyLockOutcome = { readonly kind: "locked"; readonly lock: IdempotencyKeyLock } | { readonly kind: "timed_out" };

/**
 * Mutual exclusion per (scope, key) across every instance. The request that executes holds the key's lock for the
 * length of its handler; an identical duplicate blocks in `acquire` until the holder releases it — no polling — or
 * `waitMs` passes.
 */
export interface IdempotencyKeyLocks {
	acquire(key: IdempotencyRecordKey, waitMs: number): Promise<IdempotencyKeyLockOutcome>;
}

/** The lease of the request that executes, plus the key lock it holds until it completes or releases. */
export interface IdempotencyHeldLease extends IdempotencyLease {
	readonly lock: IdempotencyKeyLock;
}

/** Outcome of {@link IdempotencyLedger.begin}. */
export type IdempotencyBeginResult =
	/** This request holds the key: execute the handler, then `complete()` or `release()` with this lease. */
	| { readonly kind: "acquired"; readonly lease: IdempotencyHeldLease }
	/** An identical request already completed: return the stored body without executing. */
	| { readonly kind: "replay"; readonly responseBody: JsonValue };

/** What `begin` decides once it holds the key lock (before the lock is attached). */
type LockedDecision = { readonly kind: "acquired"; readonly lease: IdempotencyLease } | { readonly kind: "replay"; readonly responseBody: JsonValue };

/** Outcome of {@link IdempotencyLedger.complete}. */
export type IdempotencyCompleteResult = "stored" | "lease_lost";

/** The ledger's timings, in milliseconds. */
export interface IdempotencyTiming {
	/** How long a concurrent duplicate waits for the in-flight identical request before 409 in progress. */
	readonly duplicateWaitMs: number;
	/** Lease of an IN_PROGRESS request: a crashed holder's key frees itself after it. Must exceed the slowest handler. */
	readonly inProgressLeaseMs: number;
	/** How long a COMPLETED response is replayed for the same key. */
	readonly retentionMs: number;
}

/** What the ledger is built from. */
export interface IdempotencyLedgerDependencies {
	readonly records: IdempotencyRecordStore;
	readonly locks: IdempotencyKeyLocks;
	readonly timing: IdempotencyTiming;
	/** The current time, epoch milliseconds. */
	readonly now: () => number;
	/** A fresh, unguessable fencing token per acquisition. */
	readonly newToken: () => string;
}

/** Shape of a stored response — wrapped so a `null` body round-trips. */
const StoredResponseSchema = z.object({ body: JsonValueSchema }).strict();

/**
 * The idempotency state machine per (scope, key):
 *
 * ```text
 * (none | expired) --begin--> IN_PROGRESS(lease token, key lock held) --complete(token)--> COMPLETED (replayed until expiresAt)
 *                                  |--release(token) (handler failed)--> expired → the next begin executes
 * same key + different request hash (unexpired)  → 409 IDEMPOTENCY_KEY_REUSED
 * same key + same hash while the original runs    → wait on the key lock, then replay
 *                                                   — or execute, if the original failed; still held → 409
 * ```
 *
 * Every `begin` first takes the key's lock, so all decisions about one key are serialized across instances. The
 * executing request keeps the lock until `complete` / `release`; a duplicate blocks on it instead of polling. Every
 * acquisition mints a fresh fencing token; `complete` and `release` succeed only for the current token while the
 * lease is live.
 *
 * **How to use:** `const begun = await ledger.begin(scope, key, hash)`; run the handler on `acquired`, then
 * `ledger.complete(…)` (or `ledger.release(…)` on failure); return `begun.responseBody` on `replay`.
 * **Where to use:** the idempotency interceptor (one ledger per process).
 * **Design:** explicit state machine over two ports (records + key locks: Dependency Inversion); fencing tokens
 * make a lost lease harmless.
 */
export class IdempotencyLedger {
	private readonly _deps: IdempotencyLedgerDependencies;

	/**
	 * Binds the ledger to its record store, key locks, timing, clock and token source.
	 *
	 * **How to use:** `new IdempotencyLedger({ records, locks, timing, now: Date.now, newToken: randomUUID })`.
	 * **Where to use:** the composition root.
	 * **Design:** constructor injection.
	 */
	public constructor(deps: IdempotencyLedgerDependencies) {
		this._deps = deps;
	}

	/**
	 * Claim `idempotencyKey` for one request, or return the stored response of an identical, completed request.
	 *
	 * **How to use:** see the class.
	 * **Where to use:** before running an idempotent handler.
	 * **Design:** lock → decide → keep the lock only while executing.
	 */
	public async begin(scope: string, idempotencyKey: string, requestHash: string): Promise<IdempotencyBeginResult> {
		const key: IdempotencyRecordKey = { scope, idempotencyKey };
		const locked = await this._deps.locks.acquire(key, this._deps.timing.duplicateWaitMs);
		if (locked.kind === "timed_out") {
			throw new IdempotencyRequestInProgressError();
		}
		let decision: LockedDecision;
		try {
			decision = await this.decide(key, requestHash);
		} catch (error) {
			await locked.lock.release();
			throw error;
		}
		if (decision.kind === "replay") {
			await locked.lock.release();
			return decision;
		}
		return { kind: "acquired", lease: { ...decision.lease, lock: locked.lock } };
	}

	/**
	 * Store the holder's successful response, then release the key lock (waiting duplicates wake and replay it).
	 *
	 * **How to use:** `await ledger.complete(scope, key, begun.lease, responseBody)`.
	 * **Where to use:** after the idempotent handler succeeded.
	 * **Design:** fenced write (`lease_lost` when the token is stale), lock released in `finally`.
	 */
	public async complete(scope: string, idempotencyKey: string, lease: IdempotencyHeldLease, responseBody: JsonValue): Promise<IdempotencyCompleteResult> {
		try {
			const now: number = this._deps.now();
			const stored: boolean = await this._deps.records.complete({ scope, idempotencyKey }, lease, { body: responseBody }, now + this._deps.timing.retentionMs, now);
			return stored ? "stored" : "lease_lost";
		} finally {
			await lease.lock.release();
		}
	}

	/**
	 * Free the key after a failed request, then release the key lock: a waiting duplicate wakes and executes.
	 *
	 * **How to use:** `await ledger.release(scope, key, begun.lease)`.
	 * **Where to use:** after the idempotent handler failed.
	 * **Design:** fenced release, lock released in `finally`.
	 */
	public async release(scope: string, idempotencyKey: string, lease: IdempotencyHeldLease): Promise<boolean> {
		try {
			return await this._deps.records.release({ scope, idempotencyKey }, lease, this._deps.now());
		} finally {
			await lease.lock.release();
		}
	}

	/**
	 * Under the key lock no identical request is executing in a live process, so the record alone decides: free or
	 * expired → acquire; completed → replay; another fingerprint → 409 reused; an unexpired IN_PROGRESS row is a holder
	 * that died mid-request → 409 in progress until its lease expires.
	 *
	 * **Design:** private transition function of the state machine.
	 */
	private async decide(key: IdempotencyRecordKey, requestHash: string): Promise<LockedDecision> {
		const lease: IdempotencyLease = { token: this._deps.newToken(), requestHash };
		const now: number = this._deps.now();
		const leaseExpiresAt: number = now + this._deps.timing.inProgressLeaseMs;
		const records = this._deps.records;

		if (await records.tryAcquire(key, lease, leaseExpiresAt, now)) {
			return { kind: "acquired", lease };
		}
		const existing: IdempotencyRecordSnapshot | null = await records.find(key);
		if (existing === null) {
			// A retention purge removed the row between the insert attempt and the read. Try once more.
			if (await records.tryAcquire(key, lease, leaseExpiresAt, now)) {
				return { kind: "acquired", lease };
			}
			throw new IdempotencyRequestInProgressError();
		}
		if (existing.expiresAtEpochMs <= now) {
			if (await records.takeOverExpired(key, lease, leaseExpiresAt, now)) {
				return { kind: "acquired", lease };
			}
			throw new IdempotencyRequestInProgressError();
		}
		if (existing.requestHash !== requestHash) {
			throw new IdempotencyKeyReusedError();
		}
		if (existing.status === "IN_PROGRESS") {
			throw new IdempotencyRequestInProgressError();
		}
		return { kind: "replay", responseBody: StoredResponseSchema.parse(existing.responseBody).body };
	}
}
