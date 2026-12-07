---
"@kit/cache": minor
---

Introduce `@kit/cache`: one tiered cache for a service.

- `defineCache` / `AppCache` / `TieredAppCache`: local, shared or two-tier caches with single flight, leases, stale-while-revalidate, broadcast invalidation (by key, tag, tenant or whole cache), key budgets and a circuit breaker; every shared value parsed with its schema.
- `GcmCacheCipher`: personal data encrypted inside Redis, the key version part of every key (a rotation turns old entries into misses).
- `CacheHealthIndicator`: degraded past the memory alert line, under an evicting policy, or with the circuit open.
- `./redis`: the ioredis store adapter, its atomic Lua scripts and the pub/sub `CacheInvalidationBus`.
- `./contracts`: `CacheScopeSchema`, `CacheTierSchema`. `./testing`: `InMemoryCacheStore`.
