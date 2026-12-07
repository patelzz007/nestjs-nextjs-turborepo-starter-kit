// ============================================
// cache.port.ts — the one cache port, and how a cache is declared
// ============================================
// A cache is declared once with `defineCache` next to the code that owns the data, and used through `AppCache`. Keys
// are built only by the cache: a tenant-scoped cache cannot be read or written without a tenant id, so a key without
// one cannot exist. Values read from the shared store are parsed with the declared schema; values holding personal
// data are encrypted inside it.
//
// Design: Port (`AppCache` — DIP: callers never see Redis), Value object (`CacheDefinition`: everything about one
// cache in one place), type-level scoping (`CacheScopeKey<S>` makes a missing tenant id a compile error).

import { BoundedTtlCache } from "@kit/core";
import type { z } from "zod";

import type { CacheScope, CacheTier } from "./contracts";

/** The scope argument of a tenant-scoped cache. */
export interface TenantCacheScope {
	readonly scope: "tenant";
	readonly tenantId: string;
}

/** The scope argument of a user-scoped cache. */
export interface UserCacheScope {
	readonly scope: "user";
	readonly userId: string;
}

/** The scope argument of a platform-wide cache. */
export interface PlatformCacheScope {
	readonly scope: "platform";
}

/** The scope argument a cache of scope `S` requires. */
export type CacheScopeKey<S extends CacheScope> = S extends "tenant" ? TenantCacheScope : S extends "user" ? UserCacheScope : PlatformCacheScope;

/**
 * The scope argument for one tenant.
 *
 * **How to use:** `cache.getOrLoad(PRODUCTS, tenantScope(tenantId), productId, load)`.
 * **Where to use:** every call on a tenant-scoped cache.
 * **Design:** Factory function for a value object.
 */
export function tenantScope(tenantId: string): TenantCacheScope {
	return { scope: "tenant", tenantId };
}

/**
 * The scope argument for one user.
 *
 * **How to use:** `cache.getOrLoad(SESSIONS, userScope(userId), sessionId, load)`.
 * **Where to use:** every call on a user-scoped cache.
 * **Design:** Factory function for a value object.
 */
export function userScope(userId: string): UserCacheScope {
	return { scope: "user", userId };
}

/** The scope argument of every platform-wide cache. */
export const PLATFORM_SCOPE: PlatformCacheScope = { scope: "platform" };

/** One stored value with its freshness. Times are epoch milliseconds. */
export interface CacheEnvelope<T> {
	readonly value: T;
	readonly storedAt: number;
	readonly freshUntil: number;
	readonly staleUntil: number;
}

/** What a cache counted in this process since it started. */
export interface CacheCounters {
	hits: number;
	misses: number;
	staleServed: number;
	loads: number;
	loadFailures: number;
	refusedWrites: number;
}

/** The parts of a declared cache the invalidation bus and an admin page reach without its value type. */
export interface CacheNamespaceControl {
	readonly name: string;
	readonly version: number;
	readonly scope: CacheScope;
	readonly tier: CacheTier;
	readonly containsPersonalData: boolean;
	readonly ttlMs: number;
	readonly sharedMaxKeys: number;
	readonly counters: CacheCounters;
	dropLocal(keys: readonly string[]): void;
	clearLocal(): void;
	localSize(): number;
}

/** Everything one cache declares. */
export interface CacheDefinitionOptions<T, S extends CacheScope> {
	/** `context.thing`: the key segment, metric label and admin-page name. Unique in the product. */
	readonly name: string;
	/** Bump when the schema changes: entries of other versions are never read. */
	readonly version: number;
	readonly schema: z.ZodType<T>;
	readonly scope: S;
	readonly tier: CacheTier;
	/** How long a value is fresh. A safety net: changes invalidate explicitly (after commit). */
	readonly ttlMs: number;
	/** How long after that a value may be served while one refresh runs, or when the loader fails. */
	readonly staleMs: number;
	/** Encrypted inside the shared store; kept in this process only when no cache key ring is configured. */
	readonly containsPersonalData: boolean;
	readonly localMaxEntries: number;
	/** Shared-store keys this cache may hold; past it, new values are served from the loader and not stored. */
	readonly sharedMaxKeys: number;
	/** For an expensive loader: one instance loads while the others wait up to this long or serve stale. */
	readonly leaseMs?: number;
	/** Tags a value is filed under, for `invalidateTag` (a tenant-scoped value is always filed under `tenant:<id>`). */
	readonly tags?: (value: T) => readonly string[];
}

/**
 * A declared cache. Its local tier and counters live in this process.
 *
 * **How to use:** through {@link defineCache}, never `new` directly.
 * **Where to use:** one module-level constant per cache, next to the code that owns the data.
 * **Design:** Value object + the local tier it owns (encapsulation: only the cache engine touches `local` /
 * `inFlight`); implements {@link CacheNamespaceControl} so untyped callers (bus, admin page) can still flush it.
 */
export class CacheDefinition<T, S extends CacheScope> implements CacheNamespaceControl {
	public readonly name: string;
	public readonly version: number;
	public readonly schema: z.ZodType<T>;
	public readonly scope: S;
	public readonly tier: CacheTier;
	public readonly ttlMs: number;
	public readonly staleMs: number;
	public readonly containsPersonalData: boolean;
	public readonly sharedMaxKeys: number;
	public readonly leaseMs: number | null;
	public readonly tagsOf: (value: T) => readonly string[];
	public readonly counters: CacheCounters = { hits: 0, misses: 0, staleServed: 0, loads: 0, loadFailures: 0, refusedWrites: 0 };
	/** Values held in this process, by full key. */
	public readonly local: BoundedTtlCache<string, CacheEnvelope<T>>;
	/** Loads running in this process, by full key (single flight). */
	public readonly inFlight: Map<string, Promise<T>> = new Map<string, Promise<T>>();

	/**
	 * **How to use:** through {@link defineCache}.
	 * **Where to use:** module level, one per cache.
	 * **Design:** copies the options (immutable afterwards) and builds the bounded local tier.
	 */
	public constructor(options: CacheDefinitionOptions<T, S>) {
		this.name = options.name;
		this.version = options.version;
		this.schema = options.schema;
		this.scope = options.scope;
		this.tier = options.tier;
		this.ttlMs = options.ttlMs;
		this.staleMs = options.staleMs;
		this.containsPersonalData = options.containsPersonalData;
		this.sharedMaxKeys = options.sharedMaxKeys;
		this.leaseMs = options.leaseMs ?? null;
		this.tagsOf = options.tags ?? ((): readonly string[] => []);
		this.local = new BoundedTtlCache<string, CacheEnvelope<T>>({ maxEntries: options.localMaxEntries, capacityPolicy: "evict-oldest" });
	}

	/**
	 * Forgets these keys in this process.
	 *
	 * **How to use:** called by the cache engine, never by feature code.
	 * **Where to use:** the cache engine, on an invalidation.
	 * **Design:** part of {@link CacheNamespaceControl} (ISP: what an untyped caller needs).
	 */
	public dropLocal(keys: readonly string[]): void {
		this.local.deleteMany(keys);
	}

	/**
	 * Forgets every value in this process.
	 *
	 * **How to use:** called by the cache engine, never by feature code.
	 * **Where to use:** the cache engine, on a flush.
	 * **Design:** part of {@link CacheNamespaceControl}.
	 */
	public clearLocal(): void {
		this.local.clear();
	}

	/**
	 * How many values this process holds.
	 *
	 * **How to use:** called by the cache engine, never by feature code.
	 * **Where to use:** stats and the engine's tag-index pruning.
	 * **Design:** part of {@link CacheNamespaceControl}.
	 */
	public localSize(): number {
		return this.local.size;
	}
}

/**
 * Declare a cache. One declaration per cache, next to the code that owns the data.
 *
 * **How to use:** `export const PRODUCTS = defineCache({ name: "catalog.products", version: 1, schema, scope: "tenant",
 * tier: "two-tier", ttlMs, staleMs, containsPersonalData: false, localMaxEntries, sharedMaxKeys });`.
 * **Where to use:** module level, beside the repository the cache fronts.
 * **Design:** Factory function (keeps `new` out of feature code; type parameters inferred from the options).
 */
export function defineCache<T, S extends CacheScope>(options: CacheDefinitionOptions<T, S>): CacheDefinition<T, S> {
	return new CacheDefinition<T, S>(options);
}

/** One cache's numbers for an admin page. */
export interface CacheNamespaceStats {
	readonly name: string;
	readonly version: number;
	readonly scope: CacheScope;
	readonly tier: CacheTier;
	readonly encrypted: boolean;
	readonly ttlMs: number;
	readonly localEntries: number;
	readonly sharedKeys: number | null;
	readonly sharedMaxKeys: number;
	readonly counters: Readonly<CacheCounters>;
}

/** The shared store's memory as the cache sees it. `null` without a shared store. */
export interface CacheMemoryStats {
	readonly usedBytes: number;
	readonly maxBytes: number | null;
	readonly policy: string;
}

/** The cache every caller talks to. */
export interface AppCache {
	/** Makes a declared cache known (admin page, flushes) before its first use. */
	register(...caches: readonly CacheNamespaceControl[]): void;
	/** The cached value, or `load()`'s answer (then kept for everyone). Stale values are served while one refresh runs. */
	getOrLoad<T, S extends CacheScope>(cache: CacheDefinition<T, S>, scope: CacheScopeKey<S>, id: string, load: () => Promise<T>): Promise<T>;
	/** Stores a value the caller already loaded (write-through), as `getOrLoad` would have kept it. */
	set<T, S extends CacheScope>(cache: CacheDefinition<T, S>, scope: CacheScopeKey<S>, id: string, value: T): Promise<void>;
	/** The cached value, or `null`; never loads. */
	peek<T, S extends CacheScope>(cache: CacheDefinition<T, S>, scope: CacheScopeKey<S>, id: string): Promise<T | null>;
	/** Drops one value everywhere (shared store and every instance's local copy). Call after the change commits. */
	invalidate<T, S extends CacheScope>(cache: CacheDefinition<T, S>, scope: CacheScopeKey<S>, id: string): Promise<void>;
	/** Drops every value filed under `tag` everywhere. */
	invalidateTag<T, S extends CacheScope>(cache: CacheDefinition<T, S>, tag: string): Promise<void>;
	/** Drops every value of one cache everywhere (admin action). */
	flushNamespace(name: string): Promise<void>;
	/** Drops every value of one tenant in every tenant-scoped cache everywhere (admin action). */
	flushTenant(tenantId: string): Promise<void>;
	stats(): Promise<readonly CacheNamespaceStats[]>;
	memory(): Promise<CacheMemoryStats | null>;
	/** True while repeated shared-store failures keep the shared tier switched off (it reopens by itself). */
	isCircuitOpen(): boolean;
}

/** Injection token of the {@link AppCache}. */
export const APP_CACHE: unique symbol = Symbol("APP_CACHE");

/** A percentage's denominator. */
const PERCENT = 100;
/** The only Redis policy the cache may run under: queues may share the instance and must never lose a key. */
export const REQUIRED_REDIS_MEMORY_POLICY = "noeviction";

/**
 * Whether the shared store is past `alertPercent` of its memory limit (no limit: never).
 *
 * **How to use:** `cacheMemoryOverAlert(await cache.memory(), 80)`.
 * **Where to use:** health indicators and admin pages.
 * **Design:** Pure predicate.
 */
export function cacheMemoryOverAlert(memory: CacheMemoryStats, alertPercent: number): boolean {
	return memory.maxBytes !== null && memory.maxBytes > 0 && (memory.usedBytes * PERCENT) / memory.maxBytes >= alertPercent;
}
