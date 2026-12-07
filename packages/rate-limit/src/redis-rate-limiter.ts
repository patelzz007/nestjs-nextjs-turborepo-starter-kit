// ============================================
// @kit/rate-limit redis-rate-limiter.ts — the shared, atomic rate limiter
// ============================================

import { randomUUID } from "node:crypto";

import { CaughtValueSchema, caughtValueMessage, type CaughtValue } from "@kit/core/contracts";
import type Redis from "ioredis";
import { z } from "zod";

import type {
	ConcurrencyDecision,
	ConcurrencyLease,
	ConcurrencyRequest,
	RateLimitDecision,
	RateLimiter,
	RateLimitRequest,
	RateLimitSubject,
	SlidingWindowRule,
	TokenBucketRule,
} from "./rate-limiter.port";
import type { RedisNamespace } from "@kit/core";
import { rateLimitKeyFamily, type RateLimitKeyFamily } from "./rate-limit-keys";
import { CONCURRENCY_SCRIPT, SLIDING_WINDOW_SCRIPT, TOKEN_BUCKET_SCRIPT, type RateLimitScript } from "./rate-limit-scripts";

/** A script reply: Redis turns every Lua number into an integer. */
export type ScriptReply = readonly number[];

/** What the limiter needs of Redis. {@link ioredisScriptClient} adapts the shared ioredis client. */
export interface RateLimitScriptClient {
	evalsha(sha: string, keys: readonly string[], args: readonly (string | number)[]): Promise<ScriptReply>;
	eval(source: string, keys: readonly string[], args: readonly (string | number)[]): Promise<ScriptReply>;
	del(keys: readonly string[]): Promise<void>;
	zrem(key: string, member: string): Promise<void>;
}

const ScriptReplySchema = z.array(z.number());

/**
 * Redis answers `NOSCRIPT` when the script cache does not hold the sha (a restart, a failover).
 *
 * **Design:** error classifier.
 */
function isNoScriptError(error: CaughtValue): boolean {
	return caughtValueMessage(error).startsWith("NOSCRIPT");
}

/**
 * The shared ioredis client as a {@link RateLimitScriptClient}. Replies are checked, never trusted.
 *
 * **How to use:** `new RedisRateLimiter(ioredisScriptClient(redis), namespace)`.
 * **Where to use:** the production binding.
 * **Design:** Adapter (ioredis → the kit's narrow client port, Interface Segregation).
 */
export function ioredisScriptClient(redis: Redis): RateLimitScriptClient {
	return {
		evalsha: async (sha, keys, args): Promise<ScriptReply> => ScriptReplySchema.parse(await redis.evalsha(sha, keys.length, ...keys, ...args)),
		eval: async (source, keys, args): Promise<ScriptReply> => ScriptReplySchema.parse(await redis.eval(source, keys.length, ...keys, ...args)),
		del: async (keys): Promise<void> => {
			await redis.del(...keys);
		},
		zrem: async (key, member): Promise<void> => {
			await redis.zrem(key, member);
		},
	};
}

/** Milliseconds in one second: a token bucket's rate is per second, its emission interval in ms. */
const MS_PER_SECOND = 1_000;

/** Reply slots, named (rules/27). */
interface CountingReply {
	readonly allowed: boolean;
	readonly remaining: number;
	readonly resetAfterMs: number;
	readonly retryAfterMs: number;
	readonly penalized: boolean;
}

/**
 * A counting script's reply slots, named.
 *
 * **Design:** destructuring adapter (rules/27: no numeric indices).
 */
function countingReply(reply: ScriptReply): CountingReply {
	const [allowed = 0, remaining = 0, resetAfterMs = 0, retryAfterMs = 0, penalized = 0] = reply;
	return { allowed: allowed === 1, remaining, resetAfterMs, retryAfterMs, penalized: penalized === 1 };
}

/**
 * The shared, atomic limiter: each decision is one Lua script in Redis (sliding window with penalties, token bucket,
 * concurrency leases).
 *
 * **How to use:** `new RedisRateLimiter(ioredisScriptClient(redis), namespace)`, usually behind a
 * `FailoverRateLimiter`.
 * **Where to use:** multi-instance deployments.
 * **Design:** Adapter implementing {@link RateLimiter} (Liskov: interchangeable with `MemoryRateLimiter`).
 */
export class RedisRateLimiter implements RateLimiter {
	private readonly _client: RateLimitScriptClient;
	private readonly _namespace: RedisNamespace;

	/**
	 * Binds the limiter to a script client and the product's key namespace.
	 *
	 * **How to use:** see the class.
	 * **Where to use:** the composition root.
	 * **Design:** constructor injection.
	 */
	public constructor(client: RateLimitScriptClient, namespace: RedisNamespace) {
		this._client = client;
		this._namespace = namespace;
	}

	/**
	 * One counted request, by the rule's algorithm.
	 *
	 * **How to use:** `await limiter.consume(request)`.
	 * **Where to use:** guards and services.
	 * **Design:** port method dispatching on the rule union.
	 */
	public consume(request: RateLimitRequest): Promise<RateLimitDecision> {
		const keys = rateLimitKeyFamily(this._namespace, request.policyName, request.subject);
		return request.rule.algorithm === "sliding-window"
			? this.consumeSlidingWindow(keys, request.rule, request.cost)
			: this.consumeTokenBucket(keys, request.rule, request.cost);
	}

	/**
	 * A concurrency lease, atomically, or how long to wait.
	 *
	 * **How to use:** `await limiter.acquire(request)`.
	 * **Where to use:** limiting in-flight work.
	 * **Design:** port method.
	 */
	public async acquire(request: ConcurrencyRequest): Promise<ConcurrencyDecision> {
		const keys = rateLimitKeyFamily(this._namespace, request.policyName, request.subject);
		const leaseId = randomUUID();
		const [acquired = 0, retryAfterMs = 0] = await this.run(CONCURRENCY_SCRIPT, [keys.leases], [request.rule.limit, request.rule.leaseMs, leaseId]);
		if (acquired === 1) {
			return { acquired: true, lease: { policyName: request.policyName, subject: request.subject, leaseId } };
		}
		return { acquired: false, retryAfterMs };
	}

	/**
	 * Removes the lease.
	 *
	 * **How to use:** `await limiter.release(lease)`.
	 * **Where to use:** after leased work ends.
	 * **Design:** port method.
	 */
	public async release(lease: ConcurrencyLease): Promise<void> {
		await this._client.zrem(rateLimitKeyFamily(this._namespace, lease.policyName, lease.subject).leases, lease.leaseId);
	}

	/**
	 * Deletes a subject's penalty, strikes and level.
	 *
	 * **How to use:** `await limiter.liftPenalty(policy, subject)`.
	 * **Where to use:** support unblocking a person.
	 * **Design:** port method.
	 */
	public async liftPenalty(policyName: string, subject: RateLimitSubject): Promise<void> {
		const keys = rateLimitKeyFamily(this._namespace, policyName, subject);
		await this._client.del([keys.penalty, keys.strikes, keys.penaltyLevel]);
	}

	/**
	 * The sliding-window script with its penalty arguments.
	 *
	 * **Design:** algorithm Strategy (private).
	 */
	private async consumeSlidingWindow(keys: RateLimitKeyFamily, rule: SlidingWindowRule, cost: number): Promise<RateLimitDecision> {
		const penalty = rule.penalty;
		const penaltyArgs: readonly (string | number)[] =
			penalty === null ? ["0", 0, 0, 0, 0] : ["1", penalty.strikeThreshold, penalty.strikeWindowMs, penalty.resetAfterMs, penalty.stepsMs.length, ...penalty.stepsMs];
		const reply = countingReply(
			await this.run(SLIDING_WINDOW_SCRIPT, [keys.windowBase, keys.penalty, keys.strikes, keys.penaltyLevel], [rule.limit, rule.windowMs, cost, ...penaltyArgs]),
		);
		return { ...reply, limit: rule.limit };
	}

	/**
	 * The token-bucket (GCRA) script.
	 *
	 * **Design:** algorithm Strategy (private).
	 */
	private async consumeTokenBucket(keys: RateLimitKeyFamily, rule: TokenBucketRule, cost: number): Promise<RateLimitDecision> {
		const emissionMs = MS_PER_SECOND / rule.ratePerSecond;
		const reply = countingReply(await this.run(TOKEN_BUCKET_SCRIPT, [keys.bucket], [emissionMs, rule.burst, cost]));
		return { ...reply, limit: rule.burst, penalized: false };
	}

	/**
	 * EVALSHA first; on `NOSCRIPT` the source is sent once (Redis caches it again).
	 *
	 * **Design:** retry-on-cache-miss helper.
	 */
	private async run(script: RateLimitScript, keys: readonly string[], args: readonly (string | number)[]): Promise<ScriptReply> {
		try {
			return await this._client.evalsha(script.sha, keys, args);
		} catch (error) {
			if (isNoScriptError(CaughtValueSchema.safeParse(error).data)) {
				return this._client.eval(script.source, keys, args);
			}
			throw error;
		}
	}
}
