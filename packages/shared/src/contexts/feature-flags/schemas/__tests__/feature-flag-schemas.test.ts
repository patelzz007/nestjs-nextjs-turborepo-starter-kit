import { describe, expect, it } from "vitest";

import { epochMs } from "../../../../schemas/api/common";
import { exposureDedupeKey, FeatureFlagBundleQuerySchema, type Exposure } from "../bundle";
import { ConditionSchema } from "../conditions";
import { dynamicConfigKeysFor, isValidDynamicConfigValue } from "../dynamic-configs";
import { CreateExperimentSchema } from "../experiments";
import { FlagGroupConditionsSchema } from "../flag-groups";
import { featureFlagKeysFor } from "../registry";
import { ConfigRevisionContentSchema, FlagRulesSchema, nextRolloutChangeAt, RevisionContentSchema, RolloutSchema, rolloutPercentageAt, type Rollout } from "../rules";

const RULE_ID = "019b76da-a800-7000-8000-0000000000a1";
const OTHER_RULE_ID = "019b76da-a800-7000-8000-0000000000a2";
const TENANT_ID = "019b76da-a800-7000-8000-0000000000c1";
const EXPERIMENT_ID = "019b76da-a800-7000-8000-0000000000e1";
const T0 = 1_800_000_000_000;
const HOUR = 3_600_000;

const SCHEDULED: Rollout = {
	kind: "SCHEDULED",
	steps: [
		{ at: epochMs(T0), percentage: 10 },
		{ at: epochMs(T0 + HOUR), percentage: 50 },
		{ at: epochMs(T0 + 2 * HOUR), percentage: 100 },
	],
};

function rule(id: string, overrides: object = {}): object {
	return { id, name: "Staff first", conditions: [], rollout: { kind: "FIXED", percentage: 100 }, ...overrides };
}

describe("rollouts", () => {
	it("lets in a fixed share at any time, with no change ahead", () => {
		const fixed: Rollout = { kind: "FIXED", percentage: 25 };
		expect(rolloutPercentageAt(fixed, T0)).toBe(25);
		expect(nextRolloutChangeAt(fixed, T0)).toBeNull();
	});

	it("follows a schedule: nothing before the first step, then each step's share until the next", () => {
		expect(rolloutPercentageAt(SCHEDULED, T0 - 1)).toBe(0);
		expect(rolloutPercentageAt(SCHEDULED, T0 + HOUR + 1)).toBe(50);
		expect(nextRolloutChangeAt(SCHEDULED, T0 + 1)).toBe(T0 + HOUR);
		expect(nextRolloutChangeAt(SCHEDULED, T0 + 3 * HOUR)).toBeNull();
	});

	it("needs each step after the one before it", () => {
		expect(RolloutSchema.safeParse(SCHEDULED).success).toBe(true);
		expect(
			RolloutSchema.safeParse({
				kind: "SCHEDULED",
				steps: [
					{ at: T0 + HOUR, percentage: 10 },
					{ at: T0 + HOUR, percentage: 50 },
				],
			}).success,
		).toBe(false);
	});
});

describe("rules and revisions", () => {
	it("needs every rule of a flag to have its own id", () => {
		expect(FlagRulesSchema.safeParse([rule(RULE_ID), rule(OTHER_RULE_ID)]).success).toBe(true);
		expect(FlagRulesSchema.safeParse([rule(RULE_ID), rule(RULE_ID)]).success).toBe(false);
	});

	it("reads a config revision whose rules name its own values, and refuses one with a duplicate or unknown value", () => {
		const values = [
			{ name: "standard", value: { emphasis: "standard" } },
			{ name: "bold", value: { emphasis: "bold" } },
		];
		expect(RevisionContentSchema.parse({ kind: "CONFIG", values, rules: [rule(RULE_ID, { valueName: "bold" })] })).toMatchObject({ kind: "CONFIG" });
		expect(ConfigRevisionContentSchema.safeParse({ kind: "CONFIG", values: [...values, values.at(0)], rules: [] }).success).toBe(false);
		expect(ConfigRevisionContentSchema.safeParse({ kind: "CONFIG", values, rules: [rule(RULE_ID, { valueName: "compact" })] }).success).toBe(false);
		expect(
			ConfigRevisionContentSchema.safeParse({ kind: "CONFIG", values, rules: [rule(RULE_ID, { valueName: "bold" }), rule(RULE_ID, { valueName: "bold" })] }).success,
		).toBe(false);
	});
});

describe("time conditions", () => {
	it("need a start or an end, and a start before the end", () => {
		expect(ConditionSchema.safeParse({ attribute: "TIME", from: T0, until: null }).success).toBe(true);
		expect(ConditionSchema.safeParse({ attribute: "TIME", from: null, until: T0 }).success).toBe(true);
		expect(ConditionSchema.safeParse({ attribute: "TIME", from: T0, until: T0 + HOUR }).success).toBe(true);
		expect(ConditionSchema.safeParse({ attribute: "TIME", from: null, until: null }).success).toBe(false);
		expect(ConditionSchema.safeParse({ attribute: "TIME", from: T0 + HOUR, until: T0 }).success).toBe(false);
	});
});

describe("flag groups", () => {
	it("keep membership one level deep", () => {
		expect(FlagGroupConditionsSchema.safeParse([{ attribute: "PLATFORM_STAFF", is: true }]).success).toBe(true);
		expect(FlagGroupConditionsSchema.safeParse([{ attribute: "FLAG_GROUP", operator: "IN", groupKey: "beta-testers" }]).success).toBe(false);
	});
});

describe("experiments", () => {
	const plan = {
		key: "bold-cta",
		configKey: "reward-claim-cta",
		name: "Bolder claim button",
		hypothesis: "A bolder button gets more claims.",
		trafficPercentage: 50,
		variants: [
			{ valueName: "standard", allocation: 50 },
			{ valueName: "bold", allocation: 50 },
		],
		controlValueName: "standard",
		primaryMetric: "reward-claims",
		guardrailMetrics: ["sign-ins"],
		plannedEndAt: null,
		reason: "Testing whether emphasis matters",
	};

	it("accepts a plan whose variants share the whole audience, with the control among them", () => {
		expect(CreateExperimentSchema.safeParse(plan).success).toBe(true);
	});

	it.each([
		[
			"shares that don't add up",
			{
				variants: [
					{ valueName: "standard", allocation: 50 },
					{ valueName: "bold", allocation: 40 },
				],
			},
		],
		[
			"the same value twice",
			{
				variants: [
					{ valueName: "bold", allocation: 50 },
					{ valueName: "bold", allocation: 50 },
				],
				controlValueName: "bold",
			},
		],
		["a control that isn't a variant", { controlValueName: "compact" }],
		["a primary metric that is also a guardrail", { guardrailMetrics: ["reward-claims"] }],
	])("refuses %s", (_case: string, change: object) => {
		expect(CreateExperimentSchema.safeParse({ ...plan, ...change }).success).toBe(false);
	});
});

describe("bundles and exposures", () => {
	it("asks for a location's flags only together with its tenant", () => {
		expect(FeatureFlagBundleQuerySchema.safeParse({ app: "merchant", tenantId: TENANT_ID, locationId: TENANT_ID }).success).toBe(true);
		expect(FeatureFlagBundleQuerySchema.safeParse({ app: "merchant", locationId: TENANT_ID }).success).toBe(false);
	});

	it("names one decision the same way every time, whatever is unknown about it", () => {
		const flag: Exposure = { kind: "FLAG", key: "web-activity", on: true, source: "RULE", revision: 3, ruleId: RULE_ID, at: epochMs(T0) };
		const config: Exposure = {
			kind: "CONFIG",
			key: "reward-claim-cta",
			valueName: "bold",
			source: "EXPERIMENT",
			revision: 2,
			ruleId: RULE_ID,
			experimentId: EXPERIMENT_ID,
			variant: "bold",
			at: epochMs(T0),
		};

		expect(exposureDedupeKey(flag)).toBe(`FLAG|web-activity|3|${RULE_ID}|RULE|true`);
		expect(exposureDedupeKey({ ...flag, revision: null, ruleId: null })).toBe("FLAG|web-activity|-|-|RULE|true");
		expect(exposureDedupeKey(config)).toBe(`CONFIG|reward-claim-cta|2|${RULE_ID}|EXPERIMENT|bold|${EXPERIMENT_ID}`);
		expect(exposureDedupeKey({ ...config, revision: null, ruleId: null, valueName: null, experimentId: null })).toBe("CONFIG|reward-claim-cta|-|-|EXPERIMENT|-|-");
	});
});

describe("registries", () => {
	it("lists the flags and configs an app reads", () => {
		expect(featureFlagKeysFor("admin")).toContain("showcase");
		expect(featureFlagKeysFor("api")).not.toContain("showcase");
		expect(dynamicConfigKeysFor("web")).toEqual(["reward-claim-cta"]);
		expect(dynamicConfigKeysFor("admin")).toEqual([]);
	});

	it("checks a config value against the config's own schema", () => {
		expect(isValidDynamicConfigValue("reward-claim-cta", { emphasis: "bold" })).toBe(true);
		expect(isValidDynamicConfigValue("reward-claim-cta", { emphasis: "loud" })).toBe(false);
	});
});
