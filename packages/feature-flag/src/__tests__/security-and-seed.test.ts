import { describe, expect, it } from "vitest";

import { experimentResultSeedRows, experimentSeedRow, InvalidExperimentSeedError, type ExperimentSeed } from "../seed";
import { featureFlagTablePolicies } from "../security";

const DAY_MS = 86_400_000;
const NOW = 1_800_000_000_000;

describe("featureFlagTablePolicies", () => {
	it("covers every fragment table, naming the product's roles where a policy is limited to one", () => {
		const policies = featureFlagTablePolicies({ runtime: "app_runtime", analytics: "analytics_consumer" });

		expect(new Set(Object.keys(policies))).toEqual(
			new Set([
				"experiment",
				"experimentMetricEvent",
				"experimentResult",
				"featureFlagCatalogVersion",
				"featureFlagExposure",
				"featureFlagExposureDaily",
				"featureFlagKillSwitch",
				"flagGroup",
				"flagGroupMember",
				"flagRevision",
			]),
		);
		expect(policies.flagRevision).toEqual([{ name: "flag_revision_bypass", rule: "system" }]);
		expect(policies.experiment).toEqual([
			{ name: "experiment_bypass", rule: "system", to: "app_runtime" },
			{ name: "experiments_analytics_consumer_select", rule: "roleRead", to: "analytics_consumer", where: { column: "isDeleted", equals: false } },
		]);
		expect(policies.featureFlagExposure.map((policy) => policy.to)).toEqual(["app_runtime", "analytics_consumer"]);
	});
});

const SEED: ExperimentSeed = {
	id: "exp-1",
	key: "bold-button",
	configKey: "claim-cta",
	name: "Bold button",
	hypothesis: "A bolder button leads more people to claim.",
	trafficPercentage: 50,
	variants: [
		{ valueName: "standard", allocation: 50 },
		{ valueName: "bold", allocation: 50 },
	],
	controlValueName: "standard",
	primaryMetric: "claims",
	guardrailMetrics: ["redemptions"],
	salt: "salt-1",
	reason: "After the design review",
	lifecycle: { status: "DRAFT" },
	createdBy: "admin",
	createdAt: NOW - 8 * DAY_MS,
	updatedBy: "admin",
	updatedAt: NOW - 6 * DAY_MS,
};

describe("experimentSeedRow", () => {
	it("fills a draft with no lifecycle times", () => {
		expect(experimentSeedRow(SEED)).toEqual({
			id: "exp-1",
			key: "bold-button",
			configKey: "claim-cta",
			name: "Bold button",
			hypothesis: "A bolder button leads more people to claim.",
			status: "DRAFT",
			trafficPercentage: 50,
			variants: [
				{ valueName: "standard", allocation: 50 },
				{ valueName: "bold", allocation: 50 },
			],
			controlValueName: "standard",
			primaryMetric: "claims",
			guardrailMetrics: ["redemptions"],
			salt: "salt-1",
			plannedEndAt: null,
			startedAt: null,
			stoppedAt: null,
			conclusion: null,
			reason: "After the design review",
			createdBy: "admin",
			createdAt: BigInt(NOW - 8 * DAY_MS),
			updatedBy: "admin",
			updatedAt: BigInt(NOW - 6 * DAY_MS),
		});
	});

	it("gives a running experiment its start and planned end, and a stopped one its stop and conclusion", () => {
		const running = experimentSeedRow({ ...SEED, lifecycle: { status: "RUNNING", startedAt: NOW - DAY_MS, plannedEndAt: null } });
		expect([running.status, running.startedAt, running.plannedEndAt, running.stoppedAt, running.conclusion]).toEqual(["RUNNING", BigInt(NOW - DAY_MS), null, null, null]);

		const stopped = experimentSeedRow({
			...SEED,
			lifecycle: { status: "STOPPED", startedAt: NOW - 3 * DAY_MS, plannedEndAt: NOW - DAY_MS, stoppedAt: NOW - DAY_MS, conclusion: "No difference" },
		});
		expect([stopped.startedAt, stopped.plannedEndAt, stopped.stoppedAt, stopped.conclusion]).toEqual([
			BigInt(NOW - 3 * DAY_MS),
			BigInt(NOW - DAY_MS),
			BigInt(NOW - DAY_MS),
			"No difference",
		]);
	});

	it("refuses variants that don't share all the traffic, and a control that isn't a variant", () => {
		expect(() => experimentSeedRow({ ...SEED, variants: [{ valueName: "standard", allocation: 60 }] })).toThrow(
			new InvalidExperimentSeedError("bold-button", "the variants share 60% of the traffic, not 100%"),
		);
		expect(() => experimentSeedRow({ ...SEED, controlValueName: "plain" })).toThrow('Experiment seed "bold-button": the control "plain" is not one of its variants');
		expect(new InvalidExperimentSeedError("k", "p").name).toBe("InvalidExperimentSeedError");
	});
});

describe("experimentResultSeedRows", () => {
	it("writes the control without a difference, and each treatment's rounded difference and significance", () => {
		const rows = experimentResultSeedRows({
			experimentId: "exp-1",
			metric: "claims",
			computedAt: NOW,
			control: { id: "r-standard", valueName: "standard", subjects: 412, mean: 1.84 },
			treatments: [
				{ id: "r-bold", valueName: "bold", subjects: 398, mean: 2.11, ciLow: 0.08, ciHigh: 0.46 },
				{ id: "r-loud", valueName: "loud", subjects: 401, mean: 1.9, ciLow: -0.1, ciHigh: 0.2 },
				{ id: "r-faint", valueName: "faint", subjects: 405, mean: 1.5, ciLow: -0.6, ciHigh: -0.1 },
			],
		});

		expect(rows).toEqual([
			{
				id: "r-standard",
				experimentId: "exp-1",
				metric: "claims",
				valueName: "standard",
				subjects: 412,
				mean: 1.84,
				delta: null,
				ciLow: null,
				ciHigh: null,
				significant: false,
				computedAt: BigInt(NOW),
			},
			{
				id: "r-bold",
				experimentId: "exp-1",
				metric: "claims",
				valueName: "bold",
				subjects: 398,
				mean: 2.11,
				delta: 0.27,
				ciLow: 0.08,
				ciHigh: 0.46,
				significant: true,
				computedAt: BigInt(NOW),
			},
			{
				id: "r-loud",
				experimentId: "exp-1",
				metric: "claims",
				valueName: "loud",
				subjects: 401,
				mean: 1.9,
				delta: 0.06,
				ciLow: -0.1,
				ciHigh: 0.2,
				significant: false,
				computedAt: BigInt(NOW),
			},
			{
				id: "r-faint",
				experimentId: "exp-1",
				metric: "claims",
				valueName: "faint",
				subjects: 405,
				mean: 1.5,
				delta: -0.34,
				ciLow: -0.6,
				ciHigh: -0.1,
				significant: true,
				computedAt: BigInt(NOW),
			},
		]);
	});
});
