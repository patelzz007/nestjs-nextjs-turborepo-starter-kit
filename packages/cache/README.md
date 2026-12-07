# `@kit/cache`

One cache for a service (ADR 072). Each cache is declared once with `defineCache` next to the code that owns the data, and used through the `AppCache` port. A cache keeps its values in this process (`local`), in Redis (`shared`) or both (`two-tier`). Concurrent misses share one load, an expensive loader can take a lease so only one instance loads, stale values are served while one refresh runs, and every invalidation is broadcast so each instance drops its local copy. Redis is a trust boundary: every value is parsed with its schema, and values holding personal data are encrypted inside Redis. A failing Redis opens a short circuit instead of failing requests. Which caches exist, their lifetimes and how the service wires Redis stay in the product.

| | |
|---|---|
| **Runtime** | Node (`./contracts`: anywhere) |
| **Licence** | MIT. `"private": true` until the first publish (decision P4) |
| **Forbidden consumers** | Browser and mobile bundles may import `./contracts` only (listed in `SERVER_ONLY_KIT_PACKAGES`) |

## Public exports

| Entry | What it gives | Needs |
|---|---|---|
| `@kit/cache` | `AppCache` port + `APP_CACHE` token, `defineCache` / `CacheDefinition`, `tenantScope` / `userScope` / `PLATFORM_SCOPE`, `TieredAppCache`, `GcmCacheCipher`, `CacheHealthIndicator`, the key builders, `CacheInvalidationMessageSchema`, the `CacheStoreClient` port | `@kit/core`, `@kit/encryption` |
| `@kit/cache/redis` | `ioredisCacheClient` (the store on ioredis), the atomic Lua scripts, `CacheInvalidationBus` (pub/sub) | `ioredis` |
| `@kit/cache/contracts` | `CacheScopeSchema`, `CacheTierSchema` | `zod` |
| `@kit/cache/testing` | `InMemoryCacheStore` — a working in-memory store with the scripts' semantics, for tests | — |

## Binding it

```ts
const bus = new CacheInvalidationBus({ subscriber, channel: cacheInvalidationChannel(namespace), logger });
const cache = new TieredAppCache({
	namespace,
	client: publisher === null ? null : ioredisCacheClient(publisher),
	cipher: keyRing === null ? null : new GcmCacheCipher(keyRing),
	logger, // anything with warn(message, error?) — Nest's Logger fits
});
cache.listen(bus);
await bus.onModuleInit(); // a Nest provider gets this (and onModuleDestroy) called for it

export const PRODUCTS = defineCache({ name: "catalog.products", version: 1, schema: ProductSchema, scope: "tenant", tier: "two-tier",
	ttlMs: 60_000, staleMs: 30_000, containsPersonalData: false, localMaxEntries: 1_000, sharedMaxKeys: 10_000 });
const product = await cache.getOrLoad(PRODUCTS, tenantScope(tenantId), productId, () => repository.find(productId));
await cache.invalidate(PRODUCTS, tenantScope(tenantId), productId); // after the change commits
```

Run Redis with `maxmemory-policy noeviction` (queues may share it): every entry has an expiry and each cache a key budget, so a full budget only means "not cached". `CacheHealthIndicator(cache, alertPercent)` reports degraded past the alert line, under any other policy, or while the circuit is open.

## Options

All passed in by the caller: the namespace, the Redis connections, the key ring, the logger, a clock and a sleep (for tests). The package never reads `process.env`.

## Required models

None.

## Tests

Unit tests in `__tests__/`, 100% on all four coverage metrics (R11). The engine runs against `InMemoryCacheStore` (several caches on one store behave like several instances on one Redis); the ioredis adapter against a client whose network calls are stubbed. The Lua scripts against a real Redis stay in the product's end-to-end suite.
