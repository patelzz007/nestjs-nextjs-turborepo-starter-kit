// ============================================
// @kit/rate-limit failover-rate-limiter.ts — the shared limiter with its local fallback
// ============================================
// Redis answers every decision. When it cannot (down, timing out), the policy's fail mode decides
// (ADR 071): `closed` counts locally with the full limit, refusing new subjects once the local store is
// full; `open` counts locally with the limit divided by the expected instance count, so N instances
// together stay near the shared limit.

import { CaughtValueSchema, type CaughtValue } from "@kit/core/contracts";

import type {
	ConcurrencyDecision,
	ConcurrencyLease,
	ConcurrencyRequest,
	CountingRule,
	RateLimitDecision,
	RateLimiter,
	RateLimitRequest,
	RateLimitSubject,
} from "./rate-limiter.port";

/** Where the limiter reports a shared store it could not reach (a NestJS `Logger` fits). */
export interface RateLimitLogger {
	warn(message: string, error: CaughtValue): void;
}

/** A local share of a limit is never below one. */
const MIN_LOCAL_SHARE = 1;

/**
 * The rule one instance enforces alone when the limit is shared by `instances`.
 *
 * **How to use:** `localShareOf(rule, expectedInstances)`.
 * **Where to use:** the `open` fail mode's local fallback.
 * **Design:** pure function over the rule union.
 */
export function localShareOf(rule: CountingRule, instances: number): CountingRule {
	if (rule.algorithm === "sliding-window") {
		return { ...rule, limit: Math.max(MIN_LOCAL_SHARE, Math.floor(rule.limit / instances)) };
	}
	return { ...rule, ratePerSecond: rule.ratePerSecond / instances, burst: Math.max(MIN_LOCAL_SHARE, Math.floor(rule.burst / instances)) };
}

/**
 * The warning logged when the shared store cannot answer.
 *
 * **Design:** message helper (one wording).
 */
function sharedStoreUnavailable(policyName: string): string {
	return `rate_limit.shared_store_unavailable policy=${policyName}; counting locally`;
}

/**
 * The shared (Redis) limiter with a local fallback chosen by the policy's fail mode.
 *
 * **How to use:** `new FailoverRateLimiter(redisLimiter, new MemoryRateLimiter({ maxKeys }), instances, logger)`.
 * **Where to use:** the service's one {@link RateLimiter} binding.
 * **Design:** Decorator / Proxy over two {@link RateLimiter}s (Liskov: callers see one limiter); the store failure
 * policy lives here only.
 */
export class FailoverRateLimiter implements RateLimiter {
	private readonly _shared: RateLimiter | null;
	private readonly _local: RateLimiter;
	private readonly _expectedInstances: number;
	private readonly _logger: RateLimitLogger;

	/**
	 * Binds the shared limiter (null: none configured), the local one, the expected instance count and the logger.
	 *
	 * **How to use:** see the class.
	 * **Where to use:** the composition root.
	 * **Design:** constructor injection.
	 */
	public constructor(shared: RateLimiter | null, local: RateLimiter, expectedInstances: number, logger: RateLimitLogger) {
		this._shared = shared;
		this._local = local;
		this._expectedInstances = expectedInstances;
		this._logger = logger;
	}

	/**
	 * The shared decision, or the local one (full limit when `closed`, a share when `open`).
	 *
	 * **How to use:** `const decision = await limiter.consume(request)`.
	 * **Where to use:** guards and services counting a request.
	 * **Design:** port method with fallback.
	 */
	public async consume(request: RateLimitRequest): Promise<RateLimitDecision> {
		if (this._shared !== null) {
			try {
				return await this._shared.consume(request);
			} catch (error) {
				this._logger.warn(sharedStoreUnavailable(request.policyName), CaughtValueSchema.safeParse(error).data);
			}
		}
		if (this._shared === null || request.failMode === "closed") {
			return this._local.consume(request);
		}
		return this._local.consume({ ...request, rule: localShareOf(request.rule, this._expectedInstances) });
	}

	/**
	 * A concurrency lease from the shared store, else from the local one.
	 *
	 * **How to use:** `const lease = await limiter.acquire(request)`; release it when the work ends.
	 * **Where to use:** limiting in-flight work per subject.
	 * **Design:** port method with fallback.
	 */
	public async acquire(request: ConcurrencyRequest): Promise<ConcurrencyDecision> {
		if (this._shared !== null) {
			try {
				return await this._shared.acquire(request);
			} catch (error) {
				this._logger.warn(sharedStoreUnavailable(request.policyName), CaughtValueSchema.safeParse(error).data);
			}
		}
		return this._local.acquire(request);
	}

	/**
	 * Releases the lease in both stores (wherever it was taken); a shared-store failure is logged, not thrown.
	 *
	 * **How to use:** `finally { await limiter.release(lease) }`.
	 * **Where to use:** after leased work ends.
	 * **Design:** port method.
	 */
	public async release(lease: ConcurrencyLease): Promise<void> {
		await this._local.release(lease);
		if (this._shared !== null) {
			try {
				await this._shared.release(lease);
			} catch (error) {
				this._logger.warn(sharedStoreUnavailable(lease.policyName), CaughtValueSchema.safeParse(error).data);
			}
		}
	}

	/**
	 * Lifts a subject's penalty in both stores.
	 *
	 * **How to use:** `await limiter.liftPenalty("login", subject)` from an admin action.
	 * **Where to use:** support unblocking a person.
	 * **Design:** port method.
	 */
	public async liftPenalty(policyName: string, subject: RateLimitSubject): Promise<void> {
		await this._local.liftPenalty(policyName, subject);
		if (this._shared !== null) {
			await this._shared.liftPenalty(policyName, subject);
		}
	}
}
