import { describe, expect, it } from "vitest";

import { RedisNamespace } from "@kit/core";

import { CacheHealthIndicator } from "../cache-health.indicator";
import { cacheMemoryOverAlert, REQUIRED_REDIS_MEMORY_POLICY, type CacheMemoryStats } from "../cache.port";
import { TieredAppCache } from "../tiered-app-cache";

/** The alert line a product might configure. */
const ALERT_PERCENT = 80;

/** A cache with no shared store: every tier answers from this process. */
function localCache(): TieredAppCache {
	return new TieredAppCache({ namespace: new RedisNamespace("test"), client: null, cipher: null, logger: { warn: (): void => undefined } });
}

describe("cacheMemoryOverAlert", () => {
	it("is over at the alert share of maxmemory, and never without a maxmemory", () => {
		expect(cacheMemoryOverAlert({ usedBytes: 80, maxBytes: 100, policy: "noeviction" }, 80)).toBe(true);
		expect(cacheMemoryOverAlert({ usedBytes: 79, maxBytes: 100, policy: "noeviction" }, 80)).toBe(false);
		expect(cacheMemoryOverAlert({ usedBytes: 999, maxBytes: null, policy: "noeviction" }, 80)).toBe(false);
	});
});

describe("CacheHealthIndicator", () => {
	it("is healthy without Redis (every tier answers from this process) and reports why", async () => {
		const indicator = new CacheHealthIndicator(localCache(), ALERT_PERCENT);

		await expect(indicator.isHealthy()).resolves.toBe(true);
		await expect(indicator.getReport()).resolves.toMatchObject({ circuitOpen: false, redisUsedBytes: null, redisPolicy: null, alertPercent: 80 });
	});

	it("is degraded with its circuit open, an evicting policy or memory past the alert share, and healthy otherwise", async () => {
		const healthy = (circuitOpen: boolean, memory: CacheMemoryStats): Promise<boolean> =>
			new CacheHealthIndicator({ isCircuitOpen: (): boolean => circuitOpen, memory: (): Promise<CacheMemoryStats> => Promise.resolve(memory) }, ALERT_PERCENT).isHealthy();
		const roomy: CacheMemoryStats = { usedBytes: 10, maxBytes: 100, policy: REQUIRED_REDIS_MEMORY_POLICY };

		await expect(healthy(true, roomy)).resolves.toBe(false);
		await expect(healthy(false, { ...roomy, policy: "allkeys-lru" })).resolves.toBe(false);
		await expect(healthy(false, { ...roomy, usedBytes: 95 })).resolves.toBe(false);
		await expect(healthy(false, roomy)).resolves.toBe(true);
	});
});
