/** How the cache behaves when it is at capacity and no expired entries can be removed. */
export type BoundedTtlCapacityPolicy = "evict-oldest" | "reject-new";

export interface BoundedTtlCacheOptions {
	/** Maximum number of live entries before capacity policy applies. */
	readonly maxEntries: number;
	/** Default TTL in milliseconds when `set` is called without an explicit TTL. */
	readonly defaultTtlMs?: number;
	/**
	 * `evict-oldest` — drop the least-recently-written entry (ordinary derived data).
	 * `reject-new` — refuse inserts for new keys (security-sensitive counters).
	 */
	readonly capacityPolicy?: BoundedTtlCapacityPolicy;
}

interface CacheEntry<V> {
	value: V;
	expiresAt: number;
}

export interface BoundedTtlCacheDiagnostics {
	readonly entries: number;
	readonly expiredEntries: number;
	readonly maxEntries: number;
	readonly capacityPolicy: BoundedTtlCapacityPolicy;
}

/**
 * Strongly-held cache with per-entry TTL, deterministic oldest-entry eviction,
 * and optional fail-closed capacity for security-sensitive workloads.
 *
 * **How to use:** `const cache = new BoundedTtlCache<string, Profile>({ maxEntries: 10_000, defaultTtlMs: 60_000 })`.
 * **Where to use:** in-process caches and counters that must never grow without bound.
 * **Design:** bounded cache (memory cap + TTL; the capacity policy is configuration: Strategy).
 */
export class BoundedTtlCache<K, V> {
	private readonly _maxEntries: number;
	private readonly _defaultTtlMs: number | undefined;
	private readonly _capacityPolicy: BoundedTtlCapacityPolicy;
	private readonly _store = new Map<K, CacheEntry<V>>();
	/** Oldest key first — updated on every successful `set`. */
	private readonly _insertionOrder: K[] = [];

	/**
	 * Sets the capacity, default TTL and capacity policy (default `evict-oldest`).
	 *
	 * **How to use:** see the class.
	 * **Where to use:** where the cache is owned (one per concern).
	 * **Design:** constructor configuration.
	 */
	public constructor(options: BoundedTtlCacheOptions) {
		this._maxEntries = options.maxEntries;
		this._defaultTtlMs = options.defaultTtlMs;
		this._capacityPolicy = options.capacityPolicy ?? "evict-oldest";
	}

	/**
	 * The live value for `key`, or null (an expired entry is removed on read).
	 *
	 * **How to use:** `const profile = cache.get(userId)`.
	 * **Where to use:** cache reads.
	 * **Design:** lazy expiry (no timers).
	 */
	public get(key: K, now: number = Date.now()): V | null {
		const entry = this._store.get(key);
		if (entry === undefined) {
			return null;
		}
		if (now > entry.expiresAt) {
			this.delete(key);
			return null;
		}
		return entry.value;
	}

	/**
	 * Store a value with an optional per-entry TTL.
	 *
	 * @returns `false` when `capacityPolicy` is `reject-new` and the cache is full.
	 *
	 * **How to use:** `if (!cache.set(key, value, ttlMs)) refuse()`.
	 * **Where to use:** cache writes.
	 * **Design:** sweep expired first, then apply the capacity policy (bounded memory).
	 */
	public set(key: K, value: V, ttlMs?: number, now: number = Date.now()): boolean {
		const resolvedTtl: number | undefined = ttlMs ?? this._defaultTtlMs;
		if (resolvedTtl === undefined || resolvedTtl <= 0) {
			return false;
		}

		const expiresAt: number = now + resolvedTtl;
		const existing = this._store.get(key);
		if (existing !== undefined) {
			this._store.set(key, { value, expiresAt });
			this.touchKey(key);
			return true;
		}

		this.sweepExpired(now);

		if (this._store.size >= this._maxEntries) {
			if (this._capacityPolicy === "reject-new") {
				return false;
			}
			this.evictOldest();
		}

		this._store.set(key, { value, expiresAt });
		this.touchKey(key);
		return true;
	}

	/**
	 * Whether `key` holds a live value.
	 *
	 * **How to use:** `if (cache.has(key)) …`.
	 * **Where to use:** presence checks.
	 * **Design:** query over {@link get}.
	 */
	public has(key: K, now: number = Date.now()): boolean {
		return this.get(key, now) !== null;
	}

	/**
	 * Removes `key`; true when it was there.
	 *
	 * **How to use:** `cache.delete(userId)`.
	 * **Where to use:** invalidation.
	 * **Design:** command keeping the order list in step.
	 */
	public delete(key: K): boolean {
		const removed = this._store.delete(key);
		if (removed) {
			this.removeFromOrder(key);
		}
		return removed;
	}

	/**
	 * Removes every key given; answers how many were there.
	 *
	 * **How to use:** `cache.deleteMany(userIds)`.
	 * **Where to use:** bulk invalidation.
	 * **Design:** composition of {@link delete}.
	 */
	public deleteMany(keys: readonly K[]): number {
		let removed = 0;
		for (const key of keys) {
			if (this.delete(key)) {
				removed += 1;
			}
		}
		return removed;
	}

	/**
	 * Remove every entry whose key matches `predicate` (expired or not). Returns the number removed.
	 *
	 * **How to use:** `cache.deleteWhere((key) => key.startsWith(`${tenantId}:`))`.
	 * **Where to use:** invalidating a group of keys.
	 * **Design:** predicate-driven bulk delete (keys snapshotted first: safe while deleting).
	 */
	public deleteWhere(predicate: (key: K) => boolean): number {
		const matching: K[] = [...this._store.keys()].filter(predicate);
		return this.deleteMany(matching);
	}

	/**
	 * Empties the cache.
	 *
	 * **How to use:** `cache.clear()`.
	 * **Where to use:** tests and full invalidation.
	 * **Design:** command.
	 */
	public clear(): void {
		this._store.clear();
		this._insertionOrder.length = 0;
	}

	/**
	 * Remove every expired entry. Returns the number of entries removed.
	 *
	 * **How to use:** `setInterval(() => cache.sweepExpired(), SWEEP_MS)` (also run by `set` before evicting).
	 * **Where to use:** periodic housekeeping.
	 * **Design:** eager expiry pass.
	 */
	public sweepExpired(now: number = Date.now()): number {
		let removed = 0;
		for (const [key, entry] of this._store) {
			if (now > entry.expiresAt) {
				this.delete(key);
				removed += 1;
			}
		}
		return removed;
	}

	/**
	 * How many entries are stored (expired ones not yet removed included).
	 *
	 * **How to use:** `expect(cache.size).toBe(1)`.
	 * **Where to use:** tests and metrics.
	 * **Design:** read-only query.
	 */
	public get size(): number {
		return this._store.size;
	}

	/**
	 * Entry counts, capacity and policy, for health and metrics endpoints.
	 *
	 * **How to use:** `health.cache = cache.getDiagnostics()`.
	 * **Where to use:** diagnostics.
	 * **Design:** read-only snapshot.
	 */
	public getDiagnostics(now: number = Date.now()): BoundedTtlCacheDiagnostics {
		let expiredEntries = 0;
		for (const entry of this._store.values()) {
			if (now > entry.expiresAt) {
				expiredEntries += 1;
			}
		}
		return {
			entries: this._store.size,
			expiredEntries,
			maxEntries: this._maxEntries,
			capacityPolicy: this._capacityPolicy,
		};
	}

	/**
	 * Moves `key` to the newest end of the order.
	 *
	 * **Design:** private order bookkeeping.
	 */
	private touchKey(key: K): void {
		this.removeFromOrder(key);
		this._insertionOrder.push(key);
	}

	/**
	 * Drops `key` from the order list.
	 *
	 * **Design:** private order bookkeeping.
	 */
	private removeFromOrder(key: K): void {
		const index = this._insertionOrder.indexOf(key);
		if (index >= 0) {
			this._insertionOrder.splice(index, 1);
		}
	}

	/**
	 * Evicts the oldest-written entries until there is room for one more.
	 *
	 * **Design:** private eviction step (deterministic: oldest write first).
	 */
	private evictOldest(): void {
		while (this._insertionOrder.length > 0 && this._store.size >= this._maxEntries) {
			// The loop runs only while the order is non-empty, so this takes exactly one key.
			for (const oldest of this._insertionOrder.splice(0, 1)) {
				this._store.delete(oldest);
			}
		}
	}
}
