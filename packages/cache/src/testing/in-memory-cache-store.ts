// ============================================
// testing/in-memory-cache-store.ts — a shared store for tests, with the Lua scripts' semantics
// ============================================
// Design: Test double (Fake — a working implementation of the `CacheStoreClient` port, not a mock): expiry on every
// key, the index, key budgets, tag sets, `SET NX` leases and pub/sub. Several caches given `client()` connections of
// ONE store behave like several instances on one Redis. The scripts themselves are tested against a real Redis by the
// product's end-to-end suite.

import type { CacheStoreClient, RedisMemoryInfo } from "../cache-store";

/** One stored value with its absolute expiry. */
interface StoredValue {
	readonly payload: string;
	readonly expiresAt: number;
}

/** Bytes the fake reports as its memory limit. */
const FAKE_MAX_MEMORY_BYTES = 1_000_000;

/**
 * A shared store in memory, for tests.
 *
 * **How to use:** `const store = new InMemoryCacheStore(clock.now); const a = new TieredAppCache({ …, client:
 * store.client() }); const b = new TieredAppCache({ …, client: store.client() }); store.subscribe(…)`; set
 * `store.failing = true` to make every call fail like an unreachable Redis.
 * **Where to use:** tests only (it lives in `@kit/cache/testing` for that reason).
 * **Design:** Fake (see the file header).
 */
export class InMemoryCacheStore {
	/** Every live and expired value, by key (tests inspect it). */
	public readonly values: Map<string, StoredValue> = new Map<string, StoredValue>();
	/** Every message published, in order. */
	public readonly published: { readonly channel: string; readonly message: string }[] = [];
	/** When true, every call throws as an unreachable Redis would. */
	public failing = false;
	/** How many calls reached the store (a closed circuit skips it). */
	public calls = 0;
	private readonly _indexes: Map<string, Map<string, number>> = new Map<string, Map<string, number>>();
	private readonly _tags: Map<string, Set<string>> = new Map<string, Set<string>>();
	private readonly _leases: Map<string, number> = new Map<string, number>();
	private readonly _subscribers: ((channel: string, message: string) => void)[] = [];
	private readonly _now: () => number;

	/**
	 * **How to use:** `new InMemoryCacheStore(clock.now)`.
	 * **Where to use:** tests only.
	 * **Design:** the clock is injected, so expiries follow the test's own time.
	 */
	public constructor(now: () => number) {
		this._now = now;
	}

	/**
	 * Another instance's connection to this store.
	 *
	 * **How to use:** `store.client()`, once per simulated instance.
	 * **Where to use:** the `client` option of each cache under test.
	 * **Design:** Port implementation as an object literal over this store's state.
	 */
	public client(): CacheStoreClient {
		const guard = (): void => {
			this.calls += 1;
			if (this.failing) {
				throw new Error("connect ECONNREFUSED 127.0.0.1:6379");
			}
		};
		return {
			get: (key: string): Promise<string | null> => {
				guard();
				return Promise.resolve(this.live(key));
			},
			write: (valueKey, indexKey, tagKeys, payload, ttlMs, budget): Promise<boolean> => {
				guard();
				const index = this.index(indexKey);
				if (!index.has(valueKey) && index.size >= budget) {
					return Promise.resolve(false);
				}
				this.values.set(valueKey, { payload, expiresAt: this._now() + ttlMs });
				index.set(valueKey, this._now() + ttlMs);
				for (const tagKey of tagKeys) {
					const members = this._tags.get(tagKey) ?? new Set<string>();
					members.add(valueKey);
					this._tags.set(tagKey, members);
				}
				return Promise.resolve(true);
			},
			drop: (indexKey, valueKeys): Promise<void> => {
				guard();
				for (const key of valueKeys) {
					this.values.delete(key);
					this.index(indexKey).delete(key);
				}
				return Promise.resolve();
			},
			dropTag: (tagKey, indexKey): Promise<readonly string[]> => {
				guard();
				const members = [...(this._tags.get(tagKey) ?? new Set<string>())];
				for (const key of members) {
					this.values.delete(key);
					this.index(indexKey).delete(key);
				}
				this._tags.delete(tagKey);
				return Promise.resolve(members);
			},
			dropAll: (indexKey): Promise<readonly string[]> => {
				guard();
				const members = [...this.index(indexKey).keys()];
				for (const key of members) {
					this.values.delete(key);
				}
				this._indexes.delete(indexKey);
				return Promise.resolve(members);
			},
			count: (indexKey): Promise<number> => {
				guard();
				return Promise.resolve(this.index(indexKey).size);
			},
			takeLease: (leaseKey, ttlMs): Promise<boolean> => {
				guard();
				if ((this._leases.get(leaseKey) ?? 0) > this._now()) {
					return Promise.resolve(false);
				}
				this._leases.set(leaseKey, this._now() + ttlMs);
				return Promise.resolve(true);
			},
			releaseLease: (leaseKey): Promise<void> => {
				guard();
				this._leases.delete(leaseKey);
				return Promise.resolve();
			},
			publish: (channel, message): Promise<void> => {
				guard();
				this.published.push({ channel, message });
				for (const subscriber of this._subscribers) {
					subscriber(channel, message);
				}
				return Promise.resolve();
			},
			memory: (): Promise<RedisMemoryInfo> => {
				guard();
				return Promise.resolve({ usedBytes: this.values.size, maxBytes: FAKE_MAX_MEMORY_BYTES, policy: "noeviction" });
			},
		};
	}

	/**
	 * Hears every message published on this store (as a Redis subscriber would).
	 *
	 * **How to use:** `store.subscribe((channel, message) => bus.deliver(message))`.
	 * **Where to use:** tests of cross-instance invalidation.
	 * **Design:** Observer registration.
	 */
	public subscribe(listener: (channel: string, message: string) => void): void {
		this._subscribers.push(listener);
	}

	/**
	 * **Design:** read with lazy expiry, as Redis does.
	 */
	private live(key: string): string | null {
		const stored = this.values.get(key);
		if (stored === undefined || stored.expiresAt <= this._now()) {
			this.values.delete(key);
			return null;
		}
		return stored.payload;
	}

	/**
	 * **Design:** one index, pruned of expired members on every touch (as the write script does).
	 */
	private index(indexKey: string): Map<string, number> {
		const index = this._indexes.get(indexKey) ?? new Map<string, number>();
		for (const [key, expiresAt] of index) {
			if (expiresAt <= this._now()) {
				index.delete(key);
			}
		}
		this._indexes.set(indexKey, index);
		return index;
	}
}
