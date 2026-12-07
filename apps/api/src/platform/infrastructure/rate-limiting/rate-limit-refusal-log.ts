import { Inject, Injectable, Logger } from "@nestjs/common";
import { REDIS_PUBLISHER } from "@kit/messaging/nest";
import { RateLimitRefusalLog as KitRateLimitRefusalLog } from "@kit/rate-limit";
import type Redis from "ioredis";

import { TypedConfigService } from "../../../config/typed-config.service";
import type { RateLimitRefusalsPort } from "../../application/ports/rate-limit-insights.port";

// The log itself is @kit/rate-limit's (ADR 071); this path keeps the API's imports.
export { maskSubject, REFUSAL_STREAM_MAX_ENTRIES, SUBJECT_REF_TTL_SECONDS, type RateLimitRefusal, type RecordedRefusal, type ReferencedSubject } from "@kit/rate-limit";

/**
 * Every refusal, logged and kept briefly in the API's Redis namespace. Subject references are keyed from the
 * email-verification secret (a server secret that never reaches a client), as before the move.
 */
@Injectable()
export class RateLimitRefusalLog extends KitRateLimitRefusalLog implements RateLimitRefusalsPort {
	public constructor(@Inject(TypedConfigService) config: Pick<TypedConfigService, "auth" | "redisNamespace">, @Inject(REDIS_PUBLISHER) redis: Redis | null) {
		super(redis, { subjectRefSecret: config.auth.emailVerificationSecret, key: (name: string): string => config.redisNamespace.key(name) }, new Logger("RateLimit"));
	}
}
