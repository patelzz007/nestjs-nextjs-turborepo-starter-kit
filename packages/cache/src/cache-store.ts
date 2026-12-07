// ============================================
// cache-store.ts — what the cache needs of its shared store
// ============================================
// Design: Port (ISP — exactly the operations the engine calls; `./redis` adapts ioredis to it, `./testing` holds an
// in-memory one with the same semantics).

/** The shared store's memory. */
export interface RedisMemoryInfo {
	readonly usedBytes: number;
	/** `null` when the store has no memory limit (`maxmemory 0`). */
	readonly maxBytes: number | null;
	readonly policy: string;
}

/** The shared store, as the cache engine uses it. Every write expires; budgets and tags are atomic. */
export interface CacheStoreClient {
	get(key: string): Promise<string | null>;
	/** Stores within the budget; false when the budget is full. */
	write(valueKey: string, indexKey: string, tagKeys: readonly string[], payload: string, ttlMs: number, budget: number): Promise<boolean>;
	/** Deletes values and removes them from their index. */
	drop(indexKey: string, valueKeys: readonly string[]): Promise<void>;
	/** Deletes everything filed under one tag; returns the dropped value keys. */
	dropTag(tagKey: string, indexKey: string): Promise<readonly string[]>;
	/** Deletes every value in one index; returns the dropped value keys. */
	dropAll(indexKey: string): Promise<readonly string[]>;
	/** Live keys in one index. */
	count(indexKey: string): Promise<number>;
	/** `SET NX PX`: true when this caller took the lease. */
	takeLease(leaseKey: string, ttlMs: number): Promise<boolean>;
	releaseLease(leaseKey: string): Promise<void>;
	publish(channel: string, message: string): Promise<void>;
	memory(): Promise<RedisMemoryInfo>;
}
