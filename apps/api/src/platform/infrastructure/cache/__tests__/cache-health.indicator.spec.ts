import { describe, expect, it } from "vitest";

import { localAppCache } from "../../../../../e2e/support/local-app-cache";
import { createTestTypedConfig } from "../../../../../e2e/support/test-api-env";
import { cacheMemoryOverAlert, REQUIRED_REDIS_MEMORY_POLICY, type CacheMemoryStats } from "../../../application/ports/app-cache.port";
import { CacheHealthIndicator } from "../cache-health.indicator";

describe("cacheMemoryOverAlert", () => {
	it("is over at the alert share of maxmemory, and never without a maxmemory", () => {
		expect(cacheMemoryOverAlert({ usedBytes: 80, maxBytes: 100, policy: "noeviction" }, 80)).toBe(true);
		expect(cacheMemoryOverAlert({ usedBytes: 79, maxBytes: 100, policy: "noeviction" }, 80)).toBe(false);
		expect(cacheMemoryOverAlert({ usedBytes: 999, maxBytes: null, policy: "noeviction" }, 80)).toBe(false);
	});
});

describe("CacheHealthIndicator", () => {
	it("is healthy without Redis (every tier answers from this process) and reports why", async () => {
		const indicator = new CacheHealthIndicator(localAppCache(), createTestTypedConfig());

		await expect(indicator.isHealthy()).resolves.toBe(true);
		await expect(indicator.getReport()).resolves.toMatchObject({ circuitOpen: false, redisUsedBytes: null, redisPolicy: null, alertPercent: 80 });
	});

	it("is degraded with its circuit open, an evicting policy or memory past the alert share, and healthy otherwise", async () => {
		const config = createTestTypedConfig();
		const healthy = (circuitOpen: boolean, memory: CacheMemoryStats): Promise<boolean> =>
			new CacheHealthIndicator({ isCircuitOpen: (): boolean => circuitOpen, memory: (): Promise<CacheMemoryStats> => Promise.resolve(memory) }, config).isHealthy();
		const roomy: CacheMemoryStats = { usedBytes: 10, maxBytes: 100, policy: REQUIRED_REDIS_MEMORY_POLICY };

		await expect(healthy(true, roomy)).resolves.toBe(false);
		await expect(healthy(false, { ...roomy, policy: "allkeys-lru" })).resolves.toBe(false);
		await expect(healthy(false, { ...roomy, usedBytes: 95 })).resolves.toBe(false);
		await expect(healthy(false, roomy)).resolves.toBe(true);
	});
});
