// ============================================
// nest/rate-limiter-throttler.storage.ts - @nestjs/throttler's storage, counted by the shared RateLimiter
// ============================================
// Design: Adapter — `ThrottlerStorage` (the framework's interface) over the kit's `RateLimiter` port; DIP — the
// limiter and the product's throttler table are constructor arguments (no decorators: this package compiles without
// them, like its guard; `ThrottlerStorageModule` wires it with a factory); SRP — translation only.

import type { ThrottlerStorage } from "@nestjs/throttler";

import type { RateLimiter } from "../rate-limiter.port";
import { SECURITY_PENALTY } from "../security-penalty";
import type { ThrottlerPolicies } from "./throttler-policies";

/** What `ThrottlerStorage.increment` answers (the framework does not export the record type from its root). */
export type ThrottlerStorageRecord = Awaited<ReturnType<ThrottlerStorage["increment"]>>;

const MS_PER_SECOND = 1_000;

/** The shortest time the framework is told (it reads whole seconds and turns them into `Retry-After`). */
const MIN_SECONDS = 1;

/**
 * Milliseconds as whole seconds, at least one.
 *
 * **Design:** SRP — the framework's unit, in one place.
 */
function toSeconds(milliseconds: number): number {
	return Math.max(MIN_SECONDS, Math.ceil(milliseconds / MS_PER_SECOND));
}

/**
 * `@nestjs/throttler`'s storage, counted by the shared rate limiter: one atomic sliding-window decision per call, so a
 * key can never be left without its expiry and a window edge cannot double a burst.
 *
 * **How to use:** import `ThrottlerStorageModule.forPolicies(policies)` and pass this storage as the `storage` of the
 * one `ThrottlerModule` (`ThrottlerModule.forRootAsync({ inject: [RateLimiterThrottlerStorage], useFactory: … })`).
 * **Where to use:** the product's throttling module, once.
 * **Design:** Adapter; DIP — the module injects `RATE_LIMITER` and `THROTTLER_POLICIES` into the constructor.
 */
export class RateLimiterThrottlerStorage implements ThrottlerStorage {
	private readonly _limiter: RateLimiter;
	private readonly _policies: ThrottlerPolicies;

	/**
	 * A storage counting with `limiter` under `policies`.
	 *
	 * **How to use:** `ThrottlerStorageModule` builds it; tests call `new RateLimiterThrottlerStorage(limiter, policies)`.
	 * **Where to use:** —
	 * **Design:** DIP — both collaborators injected.
	 */
	public constructor(limiter: RateLimiter, policies: ThrottlerPolicies) {
		this._limiter = limiter;
		this._policies = policies;
	}

	/**
	 * Counts one hit of `key` against `limit` per `ttl` for `throttlerName`, and answers in the framework's terms.
	 *
	 * **How to use:** called by `ThrottlerGuard`.
	 * **Where to use:** —
	 * **Design:** Adapter — request in the framework's shape, decision from the limiter, answer in the framework's
	 * shape; the framework's block duration is not used (the limiter's penalty replaces it).
	 */
	public async increment(key: string, ttl: number, limit: number, _blockDuration: number, throttlerName: string): Promise<ThrottlerStorageRecord> {
		const security = this._policies.isSecurity(throttlerName);
		const decision = await this._limiter.consume({
			policyName: this._policies.policyNameOf(throttlerName),
			rule: { algorithm: "sliding-window", limit, windowMs: ttl, penalty: security ? SECURITY_PENALTY : null },
			subject: { kind: this._policies.subjectKindOf(throttlerName), id: key },
			cost: 1,
			failMode: security ? "closed" : "open",
		});
		return {
			totalHits: decision.allowed ? limit - decision.remaining : limit + 1,
			timeToExpire: toSeconds(decision.resetAfterMs),
			isBlocked: !decision.allowed,
			timeToBlockExpire: decision.allowed ? 0 : toSeconds(decision.retryAfterMs),
		};
	}
}
