---
"@kit/rate-limit": minor
---

Add `@kit/rate-limit/nest`: the abstract `PolicyThrottlerGuard` over `@nestjs/throttler`. Exempt traffic is counted but never refused; a refusal is recorded through the product's ports and answered with `RateLimitError` and `Retry-After`; only authenticated callers receive the IETF `RateLimit-Policy` / `RateLimit` headers, for the policy nearest its limit. Subclasses pick their throttlers with `keeps(name)`, so one guard runs before authentication and one after.
