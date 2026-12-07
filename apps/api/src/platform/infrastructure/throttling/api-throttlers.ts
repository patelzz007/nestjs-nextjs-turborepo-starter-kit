// ============================================
// platform/infrastructure/throttling/api-throttlers.ts - what each of the API's throttlers counts as (ADR 071)
// ============================================
// The one table the throttler storage (`@kit/rate-limit/nest`) and the two scoped guards read: the policy name each
// `@nestjs/throttler` throttler counts under (Redis keys, the refusal log, the `RateLimit-Policy` header — the same
// SCREAMING_SNAKE names as every other policy), what it tracks, and whether it is a security throttler.
//
// Design: Value Object (the kit's `ThrottlerPolicies`), defined once — the storage and the guards cannot disagree.

import { ThrottlerPolicies } from "@kit/rate-limit/nest";

/**
 * The API's throttlers. `preAuth` and `strict` guard credentials and unauthenticated traffic: they fail closed when
 * Redis is down and carry the growing penalty. `default` (by principal) and `webhook` fail open without one.
 */
export const API_THROTTLERS: ThrottlerPolicies = new ThrottlerPolicies({
	preAuth: { policyName: "PRE_AUTH", subjectKind: "ip", security: true },
	strict: { policyName: "SECURITY_ROUTES", subjectKind: "ip", security: true },
	default: { policyName: "AUTHENTICATED_ROUTES", subjectKind: "principal", security: false },
	webhook: { policyName: "WEBHOOK", subjectKind: "ip", security: false },
});
