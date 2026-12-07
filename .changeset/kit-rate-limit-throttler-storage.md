---
"@kit/rate-limit": minor
---

Add the throttler storage to `@kit/rate-limit/nest`: `ThrottlerPolicies` (one table saying what each named `@nestjs/throttler` throttler counts as — policy name, `ip` or `principal` subject, security or not), `RateLimiterThrottlerStorage` (counts every throttler through the shared `RATE_LIMITER`, with the growing penalty on security throttlers, so every instance shares one count) and `ThrottlerStorageModule.forPolicies(table)`. The storage and the guards read the same table, so they cannot disagree on a policy name.
