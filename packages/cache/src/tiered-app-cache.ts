// ============================================
// tiered-app-cache.ts — the one cache implementation
// ============================================
// Local (this process), shared (Redis) or two-tier (local in front of Redis), per declared cache:
//
// - Single flight: concurrent misses for one key in this process share one load.
// - Lease: for a cache declaring `leaseMs`, one instance loads while the others wait for its value.
// - Stale-while-revalidate: a value past its freshness but inside `staleMs` is answered at once while
//   one refresh runs; when the loader fails, a stale value stands in for it.
// - Invalidation is explicit and broadcast: shared entries go first, then every instance drops its local
//   copy. A load that began before an invalidation is answered but not kept.
// - The shared store is a trust boundary: every value is parsed with its schema (and decrypted when it holds
//   personal data); a failure is a miss, never a crash.
// - One Redis may serve queues and cache (`noeviction`): every entry has an expiry, each cache a key
//   budget, and a refused write only means "not cached".
// - A failing shared store opens a short circuit: `two-tier` answers from this process, `shared` from the loader.
//
// Design: implements the `AppCache` port (DIP); the store, cipher, logger, clock and sleep are injected (DIP,
// testable without Redis or timers); circuit breaker around every store call; the declared cache is the Strategy for
// scope, tier, lifetimes and tags (OCP: a new cache is a declaration, not a code change here).

import { randomUUID } from "node:crypto";

import type { RedisNamespace } from "@kit/core";
import { CaughtValueSchema, type CaughtValue } from "@kit/core/contracts";
import { z } from "zod";

import type { CacheCipher } from "./cache-cipher";
import { cacheIndexKey, cacheInvalidationChannel, cacheLeaseKey, cacheTagKey, cacheValueKey, tenantTag, type CacheKeyParts } from "./cache-keys";
import type { AppCache, CacheDefinition, CacheEnvelope, CacheMemoryStats, CacheNamespaceControl, CacheNamespaceStats, CacheScopeKey } from "./cache.port";
import type { CacheScope } from "./contracts";
import type { CacheInvalidationMessage, CacheInvalidationSource } from "./cache-invalidation";
import type { CacheStoreClient } from "./cache-store";

/** Consecutive shared-store failures that open the circuit. */
export const CACHE_CIRCUIT_FAILURE_THRESHOLD = 3;
/** How long the circuit stays open. */
export const CACHE_CIRCUIT_OPEN_MS = 5_000;
/** How often a caller waiting on another instance's lease looks for the value. */
export const CACHE_LEASE_POLL_MS = 50;
/** Local tag index entries kept per cache before it is pruned of keys no longer held. */
const TAG_INDEX_PRUNE_FACTOR = 2;

/** Where the cache reports what it did not do (a refused, unreadable or failed operation). Nest's `Logger` fits. */
export interface CacheLogger {
	warn(message: string, error?: CaughtValue): void;
}

/** What {@link TieredAppCache} needs. */
export interface TieredAppCacheOptions {
	/** Prefixes every key and the invalidation channel. */
	readonly namespace: RedisNamespace;
	/** The shared store, or `null` to keep every tier in this process. */
	readonly client: CacheStoreClient | null;
	/** Encrypts personal data inside the shared store; `null` keeps such caches in this process only. */
	readonly cipher: CacheCipher | null;
	readonly logger: CacheLogger;
	readonly now?: () => number;
	readonly sleep?: (milliseconds: number) => Promise<void>;
}

/** What waiting on another instance's lease came to (see `takeLeaseOrWait`). */
type LeaseOutcome = { readonly kind: "held"; release(): Promise<void> } | { readonly kind: "value-arrived" } | { readonly kind: "none" };

const NO_LEASE: LeaseOutcome = { kind: "none" };

/**
 * A timer-backed pause.
 *
 * **Design:** the default of the injectable `sleep` (tests pass an instant one).
 */
function defaultSleep(milliseconds: number): Promise<void> {
	return new Promise<void>((resolve): void => {
		setTimeout(resolve, milliseconds);
	});
}

/**
 * The cache: local, shared or two-tier per declared cache, with single flight, leases, stale-while-revalidate,
 * broadcast invalidation and a circuit breaker.
 *
 * **How to use:** `const cache = new TieredAppCache({ namespace, client: ioredisCacheClient(redis), cipher, logger });
 * cache.listen(bus);` then bind it as the product's `AppCache`.
 * **Where to use:** once per process (all caches share it).
 * **Design:** see the file header — Port implementation, DIP, Circuit breaker, Strategy per declared cache.
 */
export class TieredAppCache implements AppCache {
	public readonly instanceId: string = randomUUID();
	private readonly _registry: Map<string, CacheNamespaceControl> = new Map<string, CacheNamespaceControl>();
	/** Local keys per cache and tag, so a tag can be dropped from this process too. */
	private readonly _localTags: Map<string, Map<string, Set<string>>> = new Map<string, Map<string, Set<string>>>();
	/** Bumped by every invalidation of a cache: a load that began before one is not kept. */
	private readonly _epochs: Map<string, number> = new Map<string, number>();
	private readonly _namespace: RedisNamespace;
	private readonly _client: CacheStoreClient | null;
	private readonly _cipher: CacheCipher | null;
	private readonly _logger: CacheLogger;
	private readonly _now: () => number;
	private readonly _sleep: (milliseconds: number) => Promise<void>;
	private _consecutiveFailures = 0;
	private _circuitOpenUntil = 0;

	/**
	 * **How to use:** `new TieredAppCache({ namespace, client, cipher, logger })` (`now` / `sleep` for tests).
	 * **Where to use:** the product's one cache factory.
	 * **Design:** constructor injection of every collaborator (DIP).
	 */
	public constructor(options: TieredAppCacheOptions) {
		this._namespace = options.namespace;
		this._client = options.client;
		this._cipher = options.cipher;
		this._logger = options.logger;
		this._now = options.now ?? Date.now;
		this._sleep = options.sleep ?? defaultSleep;
	}

	/**
	 * Applies other instances' invalidations to this process.
	 *
	 * **How to use:** `cache.listen(bus)` once, right after construction.
	 * **Where to use:** the product's cache factory.
	 * **Design:** Observer (the bus notifies; the cache ignores its own messages).
	 */
	public listen(source: CacheInvalidationSource): void {
		source.onMessage((message: CacheInvalidationMessage): void => {
			if (message.origin !== this.instanceId) {
				this.applyLocally(message);
			}
		});
	}

	/**
	 * Whether the shared store is currently skipped after repeated failures (health shows it as degraded).
	 *
	 * **How to use:** see the class example.
	 * **Where to use:** health indicators, admin pages.
	 * **Design:** Circuit breaker state query.
	 */
	public isCircuitOpen(): boolean {
		return this._now() < this._circuitOpenUntil;
	}

	/**
	 * Makes declared caches known (admin page, flushes); two different caches under one name are refused.
	 *
	 * **How to use:** `cache.register(PRODUCTS, CATEGORIES)` at module init.
	 * **Where to use:** every module that declares a cache (also done implicitly on first use).
	 * **Design:** Registry.
	 */
	public register(...caches: readonly CacheNamespaceControl[]): void {
		for (const cache of caches) {
			const known = this._registry.get(cache.name);
			if (known !== undefined && known !== cache) {
				throw new Error(`Two caches are declared with the name "${cache.name}"`);
			}
			this._registry.set(cache.name, cache);
		}
	}

	/**
	 * The cached value, or `load()`'s answer (then kept for everyone). A stale value is answered at once while one
	 * refresh runs.
	 *
	 * **How to use:** `await cache.getOrLoad(PRODUCTS, tenantScope(tenantId), id, () => repository.find(id))`.
	 * **Where to use:** read paths fronted by a declared cache.
	 * **Design:** Cache-aside with single flight and stale-while-revalidate.
	 */
	public async getOrLoad<T, S extends CacheScope>(cache: CacheDefinition<T, S>, scope: CacheScopeKey<S>, id: string, load: () => Promise<T>): Promise<T> {
		this.register(cache);
		const key = this.valueKey(cache, scope, id);
		const envelope = await this.read(cache, key);
		const now = this._now();
		if (envelope !== null && now < envelope.freshUntil) {
			cache.counters.hits += 1;
			return envelope.value;
		}
		if (envelope !== null && now < envelope.staleUntil) {
			cache.counters.staleServed += 1;
			if (!cache.inFlight.has(key)) {
				this.refreshInBackground(cache, scope, key, load, envelope);
			}
			return envelope.value;
		}
		cache.counters.misses += 1;
		return this.loadAndKeep(cache, scope, key, load, null);
	}

	/**
	 * Stores a value the caller already loaded (write-through), as `getOrLoad` would have kept it.
	 *
	 * **How to use:** see the class example.
	 * **Where to use:** after a write that produced the new value.
	 * **Design:** Write-through.
	 */
	public async set<T, S extends CacheScope>(cache: CacheDefinition<T, S>, scope: CacheScopeKey<S>, id: string, value: T): Promise<void> {
		this.register(cache);
		await this.keep(cache, scope, this.valueKey(cache, scope, id), value);
	}

	/**
	 * The cached value (fresh or stale), or `null`; never loads.
	 *
	 * **How to use:** see the class example.
	 * **Where to use:** best-effort reads that must not touch the database.
	 * **Design:** Query without side effects on the source.
	 */
	public async peek<T, S extends CacheScope>(cache: CacheDefinition<T, S>, scope: CacheScopeKey<S>, id: string): Promise<T | null> {
		this.register(cache);
		const envelope = await this.read(cache, this.valueKey(cache, scope, id));
		return envelope !== null && this._now() < envelope.staleUntil ? envelope.value : null;
	}

	/**
	 * Drops one value everywhere: the shared store first, then every instance's local copy.
	 *
	 * **How to use:** `await cache.invalidate(PRODUCTS, tenantScope(tenantId), id)` after the change commits.
	 * **Where to use:** after-commit handlers of writes.
	 * **Design:** Broadcast invalidation (epoch bump: an in-flight older load is not kept).
	 */
	public async invalidate<T, S extends CacheScope>(cache: CacheDefinition<T, S>, scope: CacheScopeKey<S>, id: string): Promise<void> {
		this.register(cache);
		const key = this.valueKey(cache, scope, id);
		this.bumpEpoch(cache.name);
		cache.dropLocal([key]);
		const client = this.sharedClient(cache);
		if (client !== null) {
			await this.guarded((): Promise<void> => client.drop(cacheIndexKey(this._namespace, this.parts(cache)), [key]), undefined);
		}
		await this.broadcast({ origin: this.instanceId, name: cache.name, keys: [key] });
	}

	/**
	 * Drops every value filed under `tag` everywhere.
	 *
	 * **How to use:** see the class example.
	 * **Where to use:** changes that affect many values at once.
	 * **Design:** Broadcast invalidation by tag.
	 */
	public async invalidateTag<T, S extends CacheScope>(cache: CacheDefinition<T, S>, tag: string): Promise<void> {
		this.register(cache);
		await this.dropTag(cache, tag);
	}

	/**
	 * Drops every value of one cache everywhere; an unknown name is refused.
	 *
	 * **How to use:** see the class example.
	 * **Where to use:** an admin "flush" action.
	 * **Design:** Broadcast invalidation of a whole namespace.
	 */
	public async flushNamespace(name: string): Promise<void> {
		const cache = this._registry.get(name);
		if (cache === undefined) {
			throw new Error(`No cache is declared with the name "${name}"`);
		}
		this.bumpEpoch(name);
		cache.clearLocal();
		this._localTags.delete(name);
		const client = this.sharedClient(cache);
		if (client !== null) {
			await this.guarded((): Promise<readonly string[]> => client.dropAll(cacheIndexKey(this._namespace, this.parts(cache))), []);
		}
		await this.broadcast({ origin: this.instanceId, name, all: true });
	}

	/**
	 * Drops every value of one tenant in every tenant-scoped cache everywhere.
	 *
	 * **How to use:** see the class example.
	 * **Where to use:** an admin action, or a tenant being removed.
	 * **Design:** Iterates the registry; each cache drops its `tenant:<id>` tag.
	 */
	public async flushTenant(tenantId: string): Promise<void> {
		for (const cache of this._registry.values()) {
			if (cache.scope === "tenant") {
				await this.dropTag(cache, tenantTag(tenantId));
			}
		}
	}

	/**
	 * Every registered cache's numbers, by name.
	 *
	 * **How to use:** see the class example.
	 * **Where to use:** an admin page.
	 * **Design:** Read model over the registry (shared-key counts behind the circuit breaker).
	 */
	public async stats(): Promise<readonly CacheNamespaceStats[]> {
		const stats: CacheNamespaceStats[] = [];
		for (const cache of [...this._registry.values()].sort((left, right): number => left.name.localeCompare(right.name))) {
			let sharedKeys: number | null = null;
			const client = this.sharedClient(cache);
			if (client !== null) {
				sharedKeys = await this.guarded((): Promise<number | null> => client.count(cacheIndexKey(this._namespace, this.parts(cache))), null);
			}
			stats.push({
				name: cache.name,
				version: cache.version,
				scope: cache.scope,
				tier: cache.tier,
				encrypted: cache.containsPersonalData && this._cipher !== null,
				ttlMs: cache.ttlMs,
				localEntries: cache.localSize(),
				sharedKeys,
				sharedMaxKeys: cache.sharedMaxKeys,
				counters: { ...cache.counters },
			});
		}
		return stats;
	}

	/**
	 * The shared store's memory, or `null` without one (or while it fails).
	 *
	 * **How to use:** see the class example.
	 * **Where to use:** health indicators, admin pages.
	 * **Design:** Query behind the circuit breaker.
	 */
	public memory(): Promise<CacheMemoryStats | null> {
		if (this._client === null) {
			return Promise.resolve(null);
		}
		const client = this._client;
		return this.guarded((): Promise<CacheMemoryStats | null> => client.memory(), null);
	}

	/**
	 * Applies an invalidation that another instance broadcast (an unknown cache is ignored).
	 *
	 * **How to use:** see the class example.
	 * **Where to use:** {@link listen} (and tests that simulate another instance).
	 * **Design:** Observer callback.
	 */
	public applyLocally(message: CacheInvalidationMessage): void {
		const cache = this._registry.get(message.name);
		if (cache === undefined) {
			return;
		}
		this.bumpEpoch(message.name);
		if (message.all === true) {
			cache.clearLocal();
			this._localTags.delete(message.name);
		}
		if (message.keys !== undefined) {
			cache.dropLocal(message.keys);
		}
		if (message.tag !== undefined) {
			cache.dropLocal(this.takeLocalTag(message.name, message.tag));
		}
	}

	/**
	 * **Design:** shared tag set first, then this process, then everyone.
	 */
	private async dropTag(cache: CacheNamespaceControl, tag: string): Promise<void> {
		this.bumpEpoch(cache.name);
		cache.dropLocal(this.takeLocalTag(cache.name, tag));
		const client = this.sharedClient(cache);
		if (client !== null) {
			const parts = this.parts(cache);
			await this.guarded((): Promise<readonly string[]> => client.dropTag(cacheTagKey(this._namespace, parts, tag), cacheIndexKey(this._namespace, parts)), []);
		}
		await this.broadcast({ origin: this.instanceId, name: cache.name, tag });
	}

	/**
	 * Starts one refresh of a stale value; its failure is logged, never thrown at the caller (who already has a value).
	 *
	 * **Design:** fire-and-forget with its own error boundary.
	 */
	private refreshInBackground<T, S extends CacheScope>(
		cache: CacheDefinition<T, S>,
		scope: CacheScopeKey<S>,
		key: string,
		load: () => Promise<T>,
		stale: CacheEnvelope<T>,
	): void {
		void this.refreshQuietly(cache, scope, key, load, stale);
	}

	/**
	 * **Design:** the error boundary of {@link refreshInBackground}.
	 */
	private async refreshQuietly<T, S extends CacheScope>(
		cache: CacheDefinition<T, S>,
		scope: CacheScopeKey<S>,
		key: string,
		load: () => Promise<T>,
		stale: CacheEnvelope<T>,
	): Promise<void> {
		try {
			await this.loadAndKeep(cache, scope, key, load, stale);
		} catch (error) {
			this._logger.warn(`cache.refresh_failed cache=${cache.name}`, CaughtValueSchema.safeParse(error).data);
		}
	}

	/**
	 * **Design:** single flight — concurrent misses for one key in this process share one load.
	 */
	private loadAndKeep<T, S extends CacheScope>(
		cache: CacheDefinition<T, S>,
		scope: CacheScopeKey<S>,
		key: string,
		load: () => Promise<T>,
		stale: CacheEnvelope<T> | null,
	): Promise<T> {
		const running = cache.inFlight.get(key);
		if (running !== undefined) {
			return running;
		}
		const loading = this.loadOnce(cache, scope, key, load, stale).finally((): void => {
			cache.inFlight.delete(key);
		});
		cache.inFlight.set(key, loading);
		return loading;
	}

	/**
	 * **Design:** lease → load → keep (unless an invalidation happened meanwhile); a failed load falls back to stale.
	 */
	private async loadOnce<T, S extends CacheScope>(
		cache: CacheDefinition<T, S>,
		scope: CacheScopeKey<S>,
		key: string,
		load: () => Promise<T>,
		stale: CacheEnvelope<T> | null,
	): Promise<T> {
		const epoch = this.epochOf(cache.name);
		const leaseKey = cacheLeaseKey(key);
		const lease = await this.takeLeaseOrWait(cache, key, leaseKey);
		if (lease.kind === "value-arrived") {
			const arrived = await this.read(cache, key);
			if (arrived !== null) {
				return arrived.value;
			}
		}
		cache.counters.loads += 1;
		let value: T;
		try {
			value = await load();
		} catch (error) {
			cache.counters.loadFailures += 1;
			if (stale !== null) {
				this._logger.warn(`cache.load_failed_serving_stale cache=${cache.name}`, CaughtValueSchema.safeParse(error).data);
				return stale.value;
			}
			throw error;
		} finally {
			if (lease.kind === "held") {
				await lease.release();
			}
		}
		if (this.epochOf(cache.name) === epoch) {
			await this.keep(cache, scope, key, value);
		}
		return value;
	}

	/**
	 * `held`: this caller loads (and releases the lease after); `value-arrived`: another instance stored it meanwhile;
	 * `none`: no lease used.
	 *
	 * **Design:** distributed lease with bounded polling.
	 */
	private async takeLeaseOrWait<T, S extends CacheScope>(cache: CacheDefinition<T, S>, key: string, leaseKey: string): Promise<LeaseOutcome> {
		const client = this.sharedClient(cache);
		const leaseMs = cache.leaseMs;
		if (leaseMs === null || client === null) {
			return NO_LEASE;
		}
		const taken = await this.guarded((): Promise<boolean> => client.takeLease(leaseKey, leaseMs), true);
		if (taken) {
			return { kind: "held", release: (): Promise<void> => this.guarded((): Promise<void> => client.releaseLease(leaseKey), undefined) };
		}
		const deadline = this._now() + leaseMs;
		while (this._now() < deadline) {
			await this._sleep(CACHE_LEASE_POLL_MS);
			const raw = await this.guarded((): Promise<string | null> => client.get(key), null);
			if (raw !== null) {
				return { kind: "value-arrived" };
			}
		}
		return NO_LEASE;
	}

	/**
	 * **Design:** writes the local tier (unless shared-only) and the shared store (within the key budget).
	 */
	private async keep<T, S extends CacheScope>(cache: CacheDefinition<T, S>, scope: CacheScopeKey<S>, key: string, value: T): Promise<void> {
		const now = this._now();
		const lifetimeMs = cache.ttlMs + cache.staleMs;
		const envelope: CacheEnvelope<T> = { value, storedAt: now, freshUntil: now + cache.ttlMs, staleUntil: now + lifetimeMs };
		const tags = [...cache.tagsOf(value), ...(scope.scope === "tenant" ? [tenantTag(scope.tenantId)] : [])];
		if (cache.tier !== "shared") {
			cache.local.set(key, envelope, lifetimeMs, now);
			this.rememberLocalTags(cache, key, tags);
		}
		const client = this.sharedClient(cache);
		if (client === null) {
			return;
		}
		const parts = this.parts(cache);
		const json = JSON.stringify(envelope);
		const payload = cache.containsPersonalData && this._cipher !== null ? this._cipher.encrypt(json, key) : json;
		const stored = await this.guarded(
			(): Promise<boolean> =>
				client.write(
					key,
					cacheIndexKey(this._namespace, parts),
					tags.map((tag: string): string => cacheTagKey(this._namespace, parts, tag)),
					payload,
					lifetimeMs,
					cache.sharedMaxKeys,
				),
			false,
		);
		if (!stored) {
			cache.counters.refusedWrites += 1;
		}
	}

	/**
	 * **Design:** local first (when fresh), then the shared store; a two-tier hit refills the local tier.
	 */
	private async read<T, S extends CacheScope>(cache: CacheDefinition<T, S>, key: string): Promise<CacheEnvelope<T> | null> {
		const now = this._now();
		const client = this.sharedClient(cache);
		if (cache.tier !== "shared") {
			const local = cache.local.get(key, now);
			if (local !== null && now < local.freshUntil) {
				return local;
			}
			if (client === null) {
				return local;
			}
		}
		if (client === null) {
			return null;
		}
		const raw = await this.guarded((): Promise<string | null> => client.get(key), null);
		if (raw === null) {
			return cache.tier === "two-tier" ? cache.local.get(key, now) : null;
		}
		const envelope = this.decode(cache, key, raw);
		if (envelope !== null && cache.tier === "two-tier") {
			cache.local.set(key, envelope, Math.max(1, envelope.staleUntil - now), now);
		}
		return envelope;
	}

	/**
	 * **Design:** the trust boundary — decrypt, parse, validate; any failure is a logged miss.
	 */
	private decode<T, S extends CacheScope>(cache: CacheDefinition<T, S>, key: string, raw: string): CacheEnvelope<T> | null {
		const schema = z.object({ value: cache.schema, storedAt: z.number(), freshUntil: z.number(), staleUntil: z.number() });
		try {
			const json = cache.containsPersonalData && this._cipher !== null ? this._cipher.decrypt(raw, key) : raw;
			const parsed = schema.safeParse(JSON.parse(json));
			if (parsed.success) {
				return parsed.data;
			}
			this._logger.warn(`cache.invalid_entry cache=${cache.name}: the stored value does not match its schema; treated as a miss`);
		} catch (error) {
			this._logger.warn(`cache.unreadable_entry cache=${cache.name}: treated as a miss`, CaughtValueSchema.safeParse(error).data);
		}
		return null;
	}

	/**
	 * Runs one shared-store call behind the circuit breaker; `fallback` when the circuit is open or the call fails.
	 *
	 * **Design:** Circuit breaker.
	 */
	private async guarded<R>(call: () => Promise<R>, fallback: R): Promise<R> {
		if (this.isCircuitOpen()) {
			return fallback;
		}
		try {
			const result = await call();
			this._consecutiveFailures = 0;
			return result;
		} catch (error) {
			this._consecutiveFailures += 1;
			if (this._consecutiveFailures >= CACHE_CIRCUIT_FAILURE_THRESHOLD) {
				this._circuitOpenUntil = this._now() + CACHE_CIRCUIT_OPEN_MS;
				this._consecutiveFailures = 0;
				this._logger.warn(
					`cache.circuit_open: the shared store failed ${String(CACHE_CIRCUIT_FAILURE_THRESHOLD)} times in a row; skipping it for ${String(CACHE_CIRCUIT_OPEN_MS)} ms`,
					CaughtValueSchema.safeParse(error).data,
				);
			} else {
				this._logger.warn("cache.redis_call_failed", CaughtValueSchema.safeParse(error).data);
			}
			return fallback;
		}
	}

	/**
	 * **Design:** publishes on the shared store (no store: no other instance to tell).
	 */
	private async broadcast(message: CacheInvalidationMessage): Promise<void> {
		if (this._client === null) {
			return;
		}
		const client = this._client;
		await this.guarded((): Promise<void> => client.publish(cacheInvalidationChannel(this._namespace), JSON.stringify(message)), undefined);
	}

	/**
	 * The store when `cache` keeps its values there: never for a local cache, nor personal data without a key ring.
	 *
	 * **Design:** the one place the "may this cache reach the shared store?" rule lives.
	 */
	private sharedClient(cache: CacheNamespaceControl): CacheStoreClient | null {
		return cache.tier === "local" || (cache.containsPersonalData && this._cipher === null) ? null : this._client;
	}

	/**
	 * **Design:** the key parts of one cache version (with the cipher's key version when encrypted).
	 */
	private parts(cache: CacheNamespaceControl): CacheKeyParts {
		return { name: cache.name, version: cache.version, keyVersion: cache.containsPersonalData && this._cipher !== null ? this._cipher.keyVersion : null };
	}

	/**
	 * **Design:** delegates to the key builders.
	 */
	private valueKey<T, S extends CacheScope>(cache: CacheDefinition<T, S>, scope: CacheScopeKey<S>, id: string): string {
		return cacheValueKey(this._namespace, this.parts(cache), scope, id);
	}

	/**
	 * **Design:** invalidation epoch of one cache (0 before the first).
	 */
	private epochOf(name: string): number {
		return this._epochs.get(name) ?? 0;
	}

	/**
	 * **Design:** marks every in-flight load of this cache as outdated.
	 */
	private bumpEpoch(name: string): void {
		this._epochs.set(name, this.epochOf(name) + 1);
	}

	/**
	 * **Design:** a local tag index, so a tag can be dropped from this process without the shared store.
	 */
	private rememberLocalTags<T, S extends CacheScope>(cache: CacheDefinition<T, S>, key: string, tags: readonly string[]): void {
		if (tags.length === 0) {
			return;
		}
		const byTag = this._localTags.get(cache.name) ?? new Map<string, Set<string>>();
		for (const tag of tags) {
			const keys = byTag.get(tag) ?? new Set<string>();
			keys.add(key);
			byTag.set(tag, keys);
		}
		this._localTags.set(cache.name, byTag);
		this.pruneLocalTags(cache, byTag);
	}

	/**
	 * Forgets keys this process no longer holds, once the index has grown well past the local cache.
	 *
	 * **Design:** amortised pruning (bounded memory without a timer).
	 */
	private pruneLocalTags<T, S extends CacheScope>(cache: CacheDefinition<T, S>, byTag: Map<string, Set<string>>): void {
		const indexed = [...byTag.values()].reduce((total: number, keys: Set<string>): number => total + keys.size, 0);
		if (indexed <= Math.max(1, cache.localSize()) * TAG_INDEX_PRUNE_FACTOR) {
			return;
		}
		// Held means held by THIS cache's clock, the one every other local read uses.
		const now = this._now();
		for (const [tag, keys] of byTag) {
			for (const key of keys) {
				if (!cache.local.has(key, now)) {
					keys.delete(key);
				}
			}
			if (keys.size === 0) {
				byTag.delete(tag);
			}
		}
	}

	/**
	 * **Design:** removes and returns one tag's local keys.
	 */
	private takeLocalTag(name: string, tag: string): string[] {
		const byTag = this._localTags.get(name);
		const keys = byTag?.get(tag);
		if (byTag === undefined || keys === undefined) {
			return [];
		}
		byTag.delete(tag);
		return [...keys];
	}
}
