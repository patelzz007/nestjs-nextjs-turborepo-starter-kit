import { describe, expect, it } from "vitest";

import { featureFlagsQueueImports, observeWiring } from "../app-module.wiring";
import { FeatureFlagsQueueModule } from "../contexts/feature-flags/public-api";

describe("observeWiring", () => {
	it("adds nothing while Observe is off", async () => {
		await expect(observeWiring(null)).resolves.toEqual({ imports: [], instrument: undefined });
	});

	it("adds the Observe module and its instrumentation hook when the config enables it", async () => {
		const wiring = await observeWiring({ appKey: "key", appSecret: "secret", serviceId: "api" });

		expect(wiring.imports).toHaveLength(1);
		expect(wiring.instrument?.instanceDecorator).toBeInstanceOf(Function);
	});
});

describe("featureFlagsQueueImports", () => {
	it("runs the flags maintenance worker only where BullMQ runs (Redis configured)", () => {
		expect(featureFlagsQueueImports("redis://localhost:6379")).toEqual([FeatureFlagsQueueModule]);
		expect(featureFlagsQueueImports(undefined)).toEqual([]);
	});
});
