// @kit/rate-limit/nest — the NestJS throttler edge over a product's policies: the shared guard (count, exempt, refuse,
// `RateLimit` headers) its pre- and post-authentication guards extend, the `@nestjs/throttler` storage counted by the
// shared `RateLimiter`, and the table of what each of the product's throttlers counts as. NestJS and @nestjs/throttler
// are optional peers.
//
// Design: Facade — one entry for the Nest edge; the core (`@kit/rate-limit`) stays framework-free.

export { PolicyThrottlerGuard, RATE_LIMIT_HEADER, RATE_LIMIT_POLICY_HEADER, type PolicyThrottlerPorts } from "./policy-throttler.guard";
export { RateLimiterThrottlerStorage, type ThrottlerStorageRecord } from "./rate-limiter-throttler.storage";
export { THROTTLER_POLICIES, ThrottlerPolicies, type ThrottlerPolicy } from "./throttler-policies";
export { ThrottlerStorageModule } from "./throttler-storage.module";
