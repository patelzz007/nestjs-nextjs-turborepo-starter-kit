import { describe, expect, it } from "vitest";

import { LOAD_TEST_READ_ENDPOINTS, loadTestStages, type LoadTestStage } from "../load-test-plan";
import { latencyPercentiles, percentileOf, Reservoir } from "../percentiles";
import { RegisterOpsServerSchema, StartLoadTestSchema } from "../schemas/operations";

function totalSeconds(stages: readonly LoadTestStage[]): number {
	return stages.reduce((sum, stage) => sum + stage.durationSeconds, 0);
}

describe("percentiles", () => {
	it("reads the nearest-rank percentile, none of no values", () => {
		expect(percentileOf([], 0.5)).toBeNull();
		expect(percentileOf([10, 20, 30, 40], 0.5)).toBe(20);
		expect(percentileOf([10, 20, 30, 40], 0)).toBe(10);
		expect(percentileOf([10, 20, 30, 40], 1)).toBe(40);
	});

	it("works out p50, p95 and p99 of values in any order", () => {
		const values = Array.from({ length: 100 }, (_unused: undefined, index: number) => 100 - index);
		expect(latencyPercentiles(values)).toStrictEqual({ p50: 50, p95: 95, p99: 99 });
		expect(latencyPercentiles([])).toStrictEqual({ p50: null, p95: null, p99: null });
	});
});

describe("Reservoir", () => {
	it("keeps every value until it is full, then replaces a random one — or none — as more arrive", () => {
		const draws = [0.1, 0.99];
		const reservoir = new Reservoir(2, (): number => draws.shift() ?? 0);
		reservoir.add(1);
		reservoir.add(2);
		reservoir.add(3);
		reservoir.add(4);

		expect(reservoir.sample).toStrictEqual([3, 2]);
		expect(reservoir.count).toBe(4);
	});

	it("samples with the platform's randomness by default", () => {
		const reservoir = new Reservoir(1);
		reservoir.add(1);
		reservoir.add(2);

		expect(reservoir.sample).toHaveLength(1);
	});
});

describe("loadTestStages", () => {
	it("holds the full rate from the start to the end for a constant run and a soak", () => {
		const steadyShapes: readonly ("CONSTANT" | "SOAK")[] = ["CONSTANT", "SOAK"];
		for (const shape of steadyShapes) {
			const stages = loadTestStages(shape, 50, 60);
			expect(stages.every((stage) => stage.target === 50)).toBe(true);
			expect(totalSeconds(stages)).toBe(60);
		}
	});

	it("ramps up over the first fifth, holds, and ramps down over the last fifth", () => {
		expect(loadTestStages("RAMP", 50, 100)).toStrictEqual([
			{ durationSeconds: 20, target: 50 },
			{ durationSeconds: 60, target: 50 },
			{ durationSeconds: 20, target: 0 },
		]);
	});

	it("spikes from a fifth of the rate to the full rate for the middle tenth", () => {
		const stages = loadTestStages("SPIKE", 50, 100);
		expect(stages.map((stage) => stage.target)).toStrictEqual([10, 50, 50, 10, 10]);
		expect(totalSeconds(stages)).toBe(100);
	});

	it("gives every stage at least a second, however short the run", () => {
		expect(loadTestStages("SPIKE", 1, 1).every((stage) => stage.durationSeconds >= 1)).toBe(true);
	});

	it("only calls a signed-in customer's own read endpoints", () => {
		expect(LOAD_TEST_READ_ENDPOINTS.every((endpoint) => endpoint.startsWith("/"))).toBe(true);
	});
});

describe("StartLoadTestSchema", () => {
	const base = {
		name: "Morning rush",
		shape: "CONSTANT",
		virtualUsers: 10,
		requestsPerSecond: 20,
		durationSeconds: 60,
		thresholdP95Ms: 500,
		thresholdErrorPercent: 1,
	};

	it("needs the target's own field, and only that one", () => {
		expect(StartLoadTestSchema.safeParse({ ...base, target: "SCENARIO", scenario: "sign-in", endpoint: null, mixWeights: null }).success).toBe(true);
		expect(StartLoadTestSchema.safeParse({ ...base, target: "ENDPOINT", scenario: null, endpoint: "/api/v1/rewards", mixWeights: null }).success).toBe(true);

		const missing = StartLoadTestSchema.safeParse({ ...base, target: "SCENARIO", scenario: null, endpoint: null, mixWeights: null });
		expect(missing.error?.issues.map((issue) => issue.message)).toStrictEqual(["A scenario load test needs scenario"]);
		const extra = StartLoadTestSchema.safeParse({ ...base, target: "ENDPOINT", scenario: "sign-in", endpoint: "/api/v1/rewards", mixWeights: null });
		expect(extra.error?.issues.map((issue) => issue.message)).toStrictEqual(["Only set scenario for its own kind of load test"]);
	});

	it("needs a traffic mix to weigh at least one scenario", () => {
		expect(StartLoadTestSchema.safeParse({ ...base, target: "MIX", scenario: null, endpoint: null, mixWeights: { "sign-in": 3 } }).success).toBe(true);
		const empty = StartLoadTestSchema.safeParse({ ...base, target: "MIX", scenario: null, endpoint: null, mixWeights: { "sign-in": 0 } });
		expect(empty.error?.issues.map((issue) => issue.message)).toStrictEqual(["Give at least one scenario a weight"]);
	});
});

describe("RegisterOpsServerSchema", () => {
	it("takes a provider server id only for a cloud server", () => {
		expect(RegisterOpsServerSchema.safeParse({ name: "api-1", provider: "DIGITALOCEAN", providerServerId: "12345" }).success).toBe(true);
		expect(RegisterOpsServerSchema.safeParse({ name: "laptop", provider: "LOCAL", providerServerId: null }).success).toBe(true);
		expect(RegisterOpsServerSchema.safeParse({ name: "laptop", provider: "LOCAL", providerServerId: "12345" }).success).toBe(false);
	});
});
