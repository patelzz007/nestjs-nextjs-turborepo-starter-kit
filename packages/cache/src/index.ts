// @kit/cache — one cache for a service: declared caches (`defineCache`) used through the `AppCache` port, kept in this
// process, in a shared store, or both; single flight, leases, stale-while-revalidate, broadcast invalidation, a circuit
// breaker, and encryption of personal data inside the shared store. The Redis store and bus are in `./redis`; the
// scope and tier schemas in `./contracts`; an in-memory store for tests in `./testing`.
export { GcmCacheCipher, type CacheCipher } from "./cache-cipher";
export { CacheHealthIndicator, type CacheHealthReport } from "./cache-health.indicator";
export { CacheInvalidationMessageSchema, type CacheInvalidationMessage, type CacheInvalidationSource } from "./cache-invalidation";
export { cacheIndexKey, cacheInvalidationChannel, cacheLeaseKey, cachePrefix, cacheTagKey, cacheValueKey, tenantTag, type CacheKeyParts } from "./cache-keys";
export {
	APP_CACHE,
	CacheDefinition,
	cacheMemoryOverAlert,
	defineCache,
	PLATFORM_SCOPE,
	REQUIRED_REDIS_MEMORY_POLICY,
	tenantScope,
	userScope,
	type AppCache,
	type CacheCounters,
	type CacheDefinitionOptions,
	type CacheEnvelope,
	type CacheMemoryStats,
	type CacheNamespaceControl,
	type CacheNamespaceStats,
	type CacheScopeKey,
	type PlatformCacheScope,
	type TenantCacheScope,
	type UserCacheScope,
} from "./cache.port";
export type { CacheStoreClient, RedisMemoryInfo } from "./cache-store";
export { CacheScopeSchema, CacheTierSchema, type CacheScope, type CacheTier } from "./contracts";
export { CACHE_CIRCUIT_FAILURE_THRESHOLD, CACHE_CIRCUIT_OPEN_MS, CACHE_LEASE_POLL_MS, TieredAppCache, type CacheLogger, type TieredAppCacheOptions } from "./tiered-app-cache";
