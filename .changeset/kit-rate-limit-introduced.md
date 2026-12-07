---
"@kit/rate-limit": minor
"@kit/core": minor
---

Introduce `@kit/rate-limit`: the rate limiter port, the Redis limiter (atomic Lua scripts), the in-process limiter, the failover between them, security penalties and destination subjects, moved from the API's platform layer; the algorithm and subject-kind schemas moved from `@workspace/shared` into its `./contracts` entry. `@kit/core` gains `BoundedTtlCache` (from `@workspace/shared`) and `RedisNamespace` (from the API).
