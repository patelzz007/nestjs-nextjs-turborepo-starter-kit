// ============================================
// cache-keys.ts — the only place cache keys are built
// ============================================
// `<namespace>:cache:<name>:v<version>[:k<key version>]:<scope>:<id>`. The scope segment comes from the typed scope
// argument, so a tenant-scoped key always carries its tenant; the key version of an encrypted cache is part of the
// key, so after a key rotation old entries are simply never read.
//
// Design: pure functions (SRP: naming only — one place to change the key layout).

import type { RedisNamespace } from "@kit/core";

import type { CacheScopeKey } from "./cache.port";
import type { CacheScope } from "./contracts";

/** What a cache version's keys are built from. */
export interface CacheKeyParts {
	readonly name: string;
	readonly version: number;
	/** The encryption key version, or `null` for a cache stored in clear. */
	readonly keyVersion: number | null;
}

/**
 * The tag every tenant-scoped value is filed under, so one tenant can be flushed in every cache.
 *
 * **How to use:** `cache.invalidateTag(PRODUCTS, tenantTag(tenantId))`.
 * **Where to use:** tenant-wide invalidations.
 * **Design:** Pure function.
 */
export function tenantTag(tenantId: string): string {
	return `tenant:${tenantId}`;
}

/**
 * The scope segment of a value key.
 *
 * **Design:** exhaustive switch — a new scope fails to compile until named.
 */
function scopeSegment<S extends CacheScope>(scope: CacheScopeKey<S>): string {
	switch (scope.scope) {
		case "tenant":
			return `t:${scope.tenantId}`;
		case "user":
			return `u:${scope.userId}`;
		case "platform":
			return "p";
	}
}

/**
 * The prefix every key of one cache version shares.
 *
 * **How to use:** called with the cache's namespace and key parts.
 * **Where to use:** the other key builders here.
 * **Design:** Pure function.
 */
export function cachePrefix(namespace: RedisNamespace, parts: CacheKeyParts): string {
	const keySegment = parts.keyVersion === null ? "" : `:k${String(parts.keyVersion)}`;
	return namespace.key(`cache:${parts.name}:v${String(parts.version)}${keySegment}`);
}

/**
 * The key of one value.
 *
 * **How to use:** called with the cache's namespace and key parts.
 * **Where to use:** the cache engine; tests that inspect the shared store.
 * **Design:** Pure function.
 */
export function cacheValueKey<S extends CacheScope>(namespace: RedisNamespace, parts: CacheKeyParts, scope: CacheScopeKey<S>, id: string): string {
	return `${cachePrefix(namespace, parts)}:${scopeSegment(scope)}:${id}`;
}

/**
 * The sorted set of one cache version's live keys (score: expiry), for its key budget, stats and flush.
 *
 * **How to use:** called with the cache's namespace and key parts.
 * **Where to use:** the cache engine.
 * **Design:** Pure function.
 */
export function cacheIndexKey(namespace: RedisNamespace, parts: CacheKeyParts): string {
	return `${cachePrefix(namespace, parts)}:#index`;
}

/**
 * The set of value keys filed under one tag.
 *
 * **How to use:** called with the cache's namespace and key parts.
 * **Where to use:** the cache engine.
 * **Design:** Pure function.
 */
export function cacheTagKey(namespace: RedisNamespace, parts: CacheKeyParts, tag: string): string {
	return `${cachePrefix(namespace, parts)}:#tag:${tag}`;
}

/**
 * The lease key of one value (one instance loads while the others wait).
 *
 * **How to use:** called with the cache's namespace and key parts.
 * **Where to use:** the cache engine.
 * **Design:** Pure function.
 */
export function cacheLeaseKey(valueKey: string): string {
	return `${valueKey}:#lease`;
}

/**
 * The pub/sub channel every instance hears invalidations on.
 *
 * **How to use:** `new CacheInvalidationBus({ subscriber, channel: cacheInvalidationChannel(namespace), logger })`.
 * **Where to use:** the engine (publishes) and the bus (subscribes) — always the same namespace.
 * **Design:** Pure function.
 */
export function cacheInvalidationChannel(namespace: RedisNamespace): string {
	return namespace.channel("cache:invalidate");
}
