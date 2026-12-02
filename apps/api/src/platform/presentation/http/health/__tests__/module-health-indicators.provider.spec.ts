import { describe, expect, it } from "vitest";

import type { ModuleHealthIndicator } from "../health.service";
import { registeredModuleHealthIndicators } from "../module-health-indicators.provider";

/** An indicator that always answers healthy (the provider only arranges them). */
function healthy(): ModuleHealthIndicator {
	return { isHealthy: (): Promise<boolean> => Promise.resolve(true) };
}

describe("registeredModuleHealthIndicators", () => {
	it("registers authorization, the schedulers and tenant isolation as critical, and the cache as not", () => {
		expect(registeredModuleHealthIndicators(healthy(), healthy(), healthy(), healthy()).map((entry) => [entry.name, entry.critical])).toEqual([
			["authorization", true],
			["maintenance-schedulers", true],
			["tenant-isolation", true],
			["cache", false],
		]);
	});

	it("adds every wired messaging indicator, never as critical", () => {
		const registered = registeredModuleHealthIndicators(healthy(), healthy(), healthy(), healthy(), healthy(), healthy(), healthy());

		expect(registered.slice(-3).map((entry) => [entry.name, entry.critical])).toEqual([
			["queue", false],
			["kafka", false],
			["rabbitmq", false],
		]);
	});
});
