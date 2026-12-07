import { Injectable } from "@nestjs/common";
import { RateLimitPolicyRegistry as KitRateLimitPolicyRegistry } from "@kit/rate-limit";

// The registry and the limit descriptions are @kit/rate-limit's (ADR 071); this path keeps the API's imports.
export { describeSlidingWindow, describeTokenBucket, describeWindow, DuplicateRateLimitPolicyError, type RateLimitPolicyDescriptor } from "@kit/rate-limit";

/** Every module registers the policies it counts here at init, so the admin Rate limits page lists every limit. */
@Injectable()
export class RateLimitPolicyRegistry extends KitRateLimitPolicyRegistry {}
