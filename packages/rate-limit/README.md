# `@kit/rate-limit`

The one rate limiter every limit goes through (ADR 071). Sliding windows can add growing penalties for a subject
that keeps hitting a security policy. Token buckets (GCRA) give a steady rate with a burst. Concurrency leases cap how
many run at once. Each decision is one atomic Lua script in Redis, so a counter can never be left without its expiry.
When Redis can't answer, `FailoverRateLimiter` counts in process. A policy that fails `closed` keeps its full limit and
refuses new subjects once the local store is full. One that fails `open` gets its limit divided by the expected
instance count.

| | |
|---|---|
| **Runtime** | Node (`node:crypto`) |
| **Licence** | MIT. `"private": true` until the first publish (decision P4) |
| **Dependencies** | `@kit/core`; peers `ioredis`, `zod` |
| **Forbidden consumers** | Browser bundles. Web and mobile may import `./contracts` only. |

## Public exports

| Entry | What it gives |
|---|---|
| `@kit/rate-limit` | The `RateLimiter` port (`consume`, `acquire`, `release`, `liftPenalty`) and its rule, request and decision types, `RATE_LIMITER`; `RedisRateLimiter` with `ioredisScriptClient`; `MemoryRateLimiter`; `FailoverRateLimiter` and `localShareOf`; the Lua scripts; `rateLimitKeyFamily`; `SECURITY_PENALTY`; `destinationSubject` (SHA-256 of a normalised address) |
| `@kit/rate-limit/contracts` | `RateLimitAlgorithmSchema`, `RateLimitSubjectKindSchema` (zod only) |
| `@kit/rate-limit/nest` | `PolicyThrottlerGuard` (abstract; subclasses implement `keeps(name)` to pick their throttlers), `PolicyThrottlerPorts`, `RATE_LIMIT_POLICY_HEADER`, `RATE_LIMIT_HEADER`. Exempt traffic is counted but never refused; a refusal is recorded and answered with `RateLimitError` and `Retry-After`; only an authenticated caller gets the `RateLimit` headers, for the policy nearest its limit. Also `ThrottlerPolicies` (what each named throttler counts as: policy name, `ip`/`principal` subject, security or not; an unknown name counts under itself, by IP, non-security), `THROTTLER_POLICIES`, `RateLimiterThrottlerStorage` (a `ThrottlerStorage` that counts every throttler through the shared `RATE_LIMITER`, with the growing penalty on security throttlers) and `ThrottlerStorageModule.forPolicies(table)`. NestJS and `@nestjs/throttler` are optional peers. |

## Options

Plain constructor arguments; nothing reads `process.env`.

| Class | Arguments |
|---|---|
| `RedisRateLimiter` | A `RateLimitScriptClient` (or `ioredisScriptClient(redis)`), and a key namespace (`RedisNamespace` from `@kit/core`) |
| `MemoryRateLimiter` | `{ maxKeys, now? }` |
| `FailoverRateLimiter` | The shared limiter (or `null`), the local one, the expected instance count, and a logger with `warn(message, error)` (a NestJS `Logger` fits) |

The policy registry and values, tenant overrides, the exemption list, the refusal log's sink, the throttler table
(the API's is `API_THROTTLERS`) and the concrete guards (their position in the guard order) stay in the application;
the shared guard and storage mechanism is `./nest`.

```ts
const API_THROTTLERS = new ThrottlerPolicies({
	strict: { policyName: "SECURITY_ROUTES", subjectKind: "ip", security: true },
	default: { policyName: "AUTHENTICATED_ROUTES", subjectKind: "principal", security: false },
});
const storage = ThrottlerStorageModule.forPolicies(API_THROTTLERS); // import it next to ThrottlerModule.forRootAsync
```

## Required models

None.

## Tests

Unit tests in `__tests__/`, at 100% on all four coverage metrics (R11). The Lua scripts are checked against a scripted
client; the API's end-to-end tests run them against a real Redis.
