// ============================================
// cache-health.indicator.ts — is the shared cache healthy?
// ============================================
// Non-critical by nature: the cache only ever speeds things up (a miss loads from the source), so a full or
// unreachable Redis degrades the instance, never takes it out of rotation. Degraded when Redis is past the alert
// percentage of its maxmemory, runs any policy but `noeviction` (queues may share the instance), or the cache's
// circuit is open.
//
// Design: structurally a `@kit/health` `ModuleHealthIndicator` (isHealthy + getReport) without depending on that
// kit — the product assigns it to the port, so the compiler still checks the fit; ISP — it needs only two cache
// methods.

import { cacheMemoryOverAlert, REQUIRED_REDIS_MEMORY_POLICY, type AppCache } from "./cache.port";

/** The cache's health report (JSON-safe scalars, as health endpoints show them). */
export interface CacheHealthReport {
	readonly [field: string]: string | number | boolean | null;
	readonly circuitOpen: boolean;
	readonly redisUsedBytes: number | null;
	readonly redisMaxBytes: number | null;
	readonly redisPolicy: string | null;
	readonly alertPercent: number;
}

/**
 * The cache's health probe.
 *
 * **How to use:** `new CacheHealthIndicator(cache, 80)`, registered as a non-critical module health indicator.
 * **Where to use:** the product's health wiring.
 * **Design:** see the file header.
 */
export class CacheHealthIndicator {
	private readonly _cache: Pick<AppCache, "isCircuitOpen" | "memory">;
	private readonly _alertPercent: number;

	/**
	 * **How to use:** `new CacheHealthIndicator(cache, alertPercent)`.
	 * **Where to use:** the product's health wiring.
	 * **Design:** constructor injection (the alert percentage is the product's setting).
	 */
	public constructor(cache: Pick<AppCache, "isCircuitOpen" | "memory">, alertPercent: number) {
		this._cache = cache;
		this._alertPercent = alertPercent;
	}

	/**
	 * Healthy unless the circuit is open, Redis is past the alert line, or Redis may evict keys.
	 *
	 * **How to use:** registered with the health service; it calls this.
	 * **Where to use:** called by the health service.
	 * **Design:** port method.
	 */
	public async isHealthy(): Promise<boolean> {
		if (this._cache.isCircuitOpen()) {
			return false;
		}
		const memory = await this._cache.memory();
		return memory === null || (memory.policy === REQUIRED_REDIS_MEMORY_POLICY && !cacheMemoryOverAlert(memory, this._alertPercent));
	}

	/**
	 * The numbers behind the verdict.
	 *
	 * **How to use:** registered with the health service; it calls this.
	 * **Where to use:** called by the health service for `/health/deep`.
	 * **Design:** port method.
	 */
	public async getReport(): Promise<CacheHealthReport> {
		const memory = await this._cache.memory();
		return {
			circuitOpen: this._cache.isCircuitOpen(),
			redisUsedBytes: memory?.usedBytes ?? null,
			redisMaxBytes: memory?.maxBytes ?? null,
			redisPolicy: memory?.policy ?? null,
			alertPercent: this._alertPercent,
		};
	}
}
