// ============================================
// @kit/rate-limit memory-rate-limiter.ts — the in-process rate limiter
// ============================================
// The same algorithms as the Redis scripts, counted in this process only: the store when there is no
// Redis (a single local process) and the fallback while Redis cannot answer. Every store is bounded;
// when one is full a NEW subject is refused under `failMode: "closed"` and let through under `"open"`.

import { randomUUID } from "node:crypto";

import { BoundedTtlCache } from "@kit/core";

import type {
	ConcurrencyDecision,
	ConcurrencyLease,
	ConcurrencyRequest,
	RateLimitDecision,
	RateLimiter,
	RateLimitFailMode,
	RateLimitRequest,
	RateLimitSubject,
	SlidingWindowRule,
	TokenBucketRule,
} from "./rate-limiter.port";

const MS_PER_SECOND = 1_000;

/** Sliding-window counters live two windows (the current one is the next one's "previous"). */
const WINDOWS_KEPT = 2;

export interface MemoryRateLimiterOptions {
	readonly maxKeys: number;
	readonly now?: () => number;
}

/**
 * The in-process key of one policy's subject.
 *
 * **Design:** key helper.
 */
function familyKey(policyName: string, subject: RateLimitSubject): string {
	return `${policyName}:${subject.kind}:${subject.id}`;
}

/**
 * The same algorithms as the Redis scripts, counted in this process only, in bounded stores.
 *
 * **How to use:** `new MemoryRateLimiter({ maxKeys: 100_000 })` (optionally a test clock as `now`).
 * **Where to use:** a single local process, and the local side of `FailoverRateLimiter`.
 * **Design:** implements {@link RateLimiter} (Liskov: interchangeable with `RedisRateLimiter`); the clock is
 * injectable (Dependency Inversion).
 */
export class MemoryRateLimiter implements RateLimiter {
	private readonly _windows: BoundedTtlCache<string, number>;
	private readonly _penalties: BoundedTtlCache<string, number>;
	private readonly _strikes: BoundedTtlCache<string, number>;
	private readonly _levels: BoundedTtlCache<string, number>;
	private readonly _buckets: BoundedTtlCache<string, number>;
	private readonly _leases: BoundedTtlCache<string, Map<string, number>>;
	private readonly _now: () => number;

	/**
	 * Six bounded stores (windows, penalties, strikes, levels, buckets, leases) that refuse new keys when full.
	 *
	 * **How to use:** see the class.
	 * **Where to use:** the composition root.
	 * **Design:** constructor injection of bounds and clock.
	 */
	public constructor(options: MemoryRateLimiterOptions) {
		const bounded = (): { maxEntries: number; capacityPolicy: "reject-new" } => ({ maxEntries: options.maxKeys, capacityPolicy: "reject-new" });
		this._windows = new BoundedTtlCache<string, number>(bounded());
		this._penalties = new BoundedTtlCache<string, number>(bounded());
		this._strikes = new BoundedTtlCache<string, number>(bounded());
		this._levels = new BoundedTtlCache<string, number>(bounded());
		this._buckets = new BoundedTtlCache<string, number>(bounded());
		this._leases = new BoundedTtlCache<string, Map<string, number>>(bounded());
		this._now = options.now ?? Date.now;
	}

	/**
	 * One counted request, by the rule's algorithm.
	 *
	 * **How to use:** `await limiter.consume(request)`.
	 * **Where to use:** guards and services.
	 * **Design:** port method dispatching on the rule union.
	 */
	public consume(request: RateLimitRequest): Promise<RateLimitDecision> {
		const family = familyKey(request.policyName, request.subject);
		return Promise.resolve(
			request.rule.algorithm === "sliding-window"
				? this.consumeSlidingWindow(family, request.rule, request.cost, request.failMode)
				: this.consumeTokenBucket(family, request.rule, request.cost, request.failMode),
		);
	}

	/**
	 * A concurrency lease, or how long to wait.
	 *
	 * **How to use:** `await limiter.acquire(request)`.
	 * **Where to use:** limiting in-flight work.
	 * **Design:** port method.
	 */
	public acquire(request: ConcurrencyRequest): Promise<ConcurrencyDecision> {
		return Promise.resolve(this.acquireNow(request));
	}

	/**
	 * Removes the lease.
	 *
	 * **How to use:** `await limiter.release(lease)`.
	 * **Where to use:** after leased work ends.
	 * **Design:** port method.
	 */
	public release(lease: ConcurrencyLease): Promise<void> {
		this._leases.get(familyKey(lease.policyName, lease.subject), this._now())?.delete(lease.leaseId);
		return Promise.resolve();
	}

	/**
	 * Clears a subject's penalty, strikes and level.
	 *
	 * **How to use:** `await limiter.liftPenalty(policy, subject)`.
	 * **Where to use:** support unblocking a person.
	 * **Design:** port method.
	 */
	public liftPenalty(policyName: string, subject: RateLimitSubject): Promise<void> {
		const family = familyKey(policyName, subject);
		this._penalties.delete(family);
		this._strikes.delete(family);
		this._levels.delete(family);
		return Promise.resolve();
	}

	/**
	 * The synchronous lease decision (live leases only; a full store refuses under `closed`).
	 *
	 * **Design:** algorithm body behind {@link acquire}.
	 */
	private acquireNow(request: ConcurrencyRequest): ConcurrencyDecision {
		const now = this._now();
		const family = familyKey(request.policyName, request.subject);
		const live = new Map<string, number>([...(this._leases.get(family, now) ?? new Map<string, number>())].filter(([, expiresAt]): boolean => expiresAt > now));
		if (live.size >= request.rule.limit) {
			const soonest = Math.min(...live.values());
			return { acquired: false, retryAfterMs: Math.max(1, soonest - now) };
		}
		const leaseId = randomUUID();
		live.set(leaseId, now + request.rule.leaseMs);
		if (!this._leases.set(family, live, request.rule.leaseMs, now) && request.failMode === "closed") {
			return { acquired: false, retryAfterMs: request.rule.leaseMs };
		}
		return { acquired: true, lease: { policyName: request.policyName, subject: request.subject, leaseId } };
	}

	/**
	 * The sliding-window count (weighted previous window + current), with penalties.
	 *
	 * **Design:** algorithm Strategy (private), mirrors the Lua script.
	 */
	private consumeSlidingWindow(family: string, rule: SlidingWindowRule, cost: number, failMode: RateLimitFailMode): RateLimitDecision {
		const now = this._now();
		const refused = (resetAfterMs: number, retryAfterMs: number, penalized: boolean): RateLimitDecision => ({
			allowed: false,
			limit: rule.limit,
			remaining: 0,
			resetAfterMs,
			retryAfterMs,
			penalized,
		});
		if (rule.penalty !== null) {
			const penaltyEndsAt = this._penalties.get(family, now);
			if (penaltyEndsAt !== null && penaltyEndsAt > now) {
				return refused(penaltyEndsAt - now, penaltyEndsAt - now, true);
			}
		}
		const window = Math.floor(now / rule.windowMs);
		const elapsed = now - window * rule.windowMs;
		const resetAfterMs = rule.windowMs - elapsed;
		const current = this._windows.get(`${family}:${String(window)}`, now) ?? 0;
		const previous = this._windows.get(`${family}:${String(window - 1)}`, now) ?? 0;
		const used = previous * (resetAfterMs / rule.windowMs) + current;
		if (used + cost > rule.limit) {
			const room = rule.limit - current - cost;
			const retry = previous > 0 && room >= 0 ? Math.ceil(rule.windowMs * (1 - room / previous)) - elapsed : resetAfterMs;
			const penaltyMs = this.strike(family, rule, now);
			return penaltyMs === null ? refused(resetAfterMs, Math.max(1, retry), false) : refused(penaltyMs, penaltyMs, true);
		}
		const stored = this._windows.set(`${family}:${String(window)}`, current + cost, rule.windowMs * WINDOWS_KEPT, now);
		if (!stored && failMode === "closed") {
			return refused(resetAfterMs, resetAfterMs, false);
		}
		return { allowed: true, limit: rule.limit, remaining: Math.floor(rule.limit - used - cost), resetAfterMs, retryAfterMs: 0, penalized: false };
	}

	/**
	 * Records one refusal; returns the penalty's length when this refusal starts one.
	 *
	 * **Design:** escalating-penalty step (mirrors the Lua script).
	 */
	private strike(family: string, rule: SlidingWindowRule, now: number): number | null {
		const penalty = rule.penalty;
		if (penalty === null) {
			return null;
		}
		const strikes = (this._strikes.get(family, now) ?? 0) + 1;
		const level = this._levels.get(family, now);
		if (level !== null) {
			this._levels.set(family, level, penalty.resetAfterMs, now);
		}
		if (strikes < penalty.strikeThreshold) {
			this._strikes.set(family, strikes, penalty.strikeWindowMs, now);
			return null;
		}
		const nextLevel = Math.min((level ?? 0) + 1, penalty.stepsMs.length);
		this._levels.set(family, nextLevel, penalty.resetAfterMs, now);
		this._strikes.delete(family);
		const duration = penalty.stepsMs.at(nextLevel - 1) ?? penalty.resetAfterMs;
		this._penalties.set(family, now + duration, duration, now);
		return duration;
	}

	/**
	 * The token bucket as GCRA (theoretical arrival time).
	 *
	 * **Design:** algorithm Strategy (private), mirrors the Lua script.
	 */
	private consumeTokenBucket(family: string, rule: TokenBucketRule, cost: number, failMode: RateLimitFailMode): RateLimitDecision {
		const now = this._now();
		const emissionMs = MS_PER_SECOND / rule.ratePerSecond;
		const tat = Math.max(this._buckets.get(family, now) ?? now, now);
		const tolerance = emissionMs * rule.burst;
		const newTat = tat + emissionMs * cost;
		const allowAt = newTat - tolerance;
		if (allowAt > now) {
			return { allowed: false, limit: rule.burst, remaining: 0, resetAfterMs: Math.ceil(tat - now), retryAfterMs: Math.ceil(allowAt - now), penalized: false };
		}
		const stored = this._buckets.set(family, newTat, Math.max(1, Math.ceil(newTat - now)), now);
		if (!stored && failMode === "closed") {
			return { allowed: false, limit: rule.burst, remaining: 0, resetAfterMs: Math.ceil(emissionMs), retryAfterMs: Math.ceil(emissionMs), penalized: false };
		}
		return {
			allowed: true,
			limit: rule.burst,
			remaining: Math.floor((tolerance - (newTat - now)) / emissionMs),
			resetAfterMs: Math.ceil(newTat - now),
			retryAfterMs: 0,
			penalized: false,
		};
	}
}
