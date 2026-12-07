import { describe, expect, it } from "vitest";

import { epochMs } from "@kit/core/contracts";

import { DecisionStepKindSchema, ENGINE_DECISION_SOURCES } from "../decision";
import { earliestRolloutChange, nextRolloutChangeAt, PercentageSchema, rolloutPercentageAt, RolloutSchema, type Rollout } from "../rollout";

const T0 = 1_800_000_000_000;
const HOUR_MS = 3_600_000;

const SCHEDULED: Rollout = {
	kind: "SCHEDULED",
	steps: [
		{ at: epochMs(T0), percentage: 10 },
		{ at: epochMs(T0 + HOUR_MS), percentage: 50 },
	],
};

describe("rollout schemas", () => {
	it("accepts whole percentages 0–100 only", () => {
		expect(PercentageSchema.safeParse(100).success).toBe(true);
		expect(PercentageSchema.safeParse(101).success).toBe(false);
		expect(PercentageSchema.safeParse(2.5).success).toBe(false);
	});

	it("accepts a fixed share and ascending scheduled steps, and refuses steps out of order or too few", () => {
		expect(RolloutSchema.parse({ kind: "FIXED", percentage: 25 })).toEqual({ kind: "FIXED", percentage: 25 });
		expect(
			RolloutSchema.safeParse({
				kind: "SCHEDULED",
				steps: [
					{ at: T0, percentage: 10 },
					{ at: T0 + HOUR_MS, percentage: 50 },
				],
			}).success,
		).toBe(true);

		const backwards = RolloutSchema.safeParse({
			kind: "SCHEDULED",
			steps: [
				{ at: T0, percentage: 10 },
				{ at: T0, percentage: 50 },
			],
		});
		expect(backwards.error?.issues.map((issue) => issue.message)).toEqual(["Each step must come after the one before it"]);
		expect(RolloutSchema.safeParse({ kind: "SCHEDULED", steps: [{ at: T0, percentage: 10 }] }).success).toBe(false);
	});
});

describe("rollout clock", () => {
	it("reads a fixed share at any time, and a scheduled one as 0 before its first step then each step's share", () => {
		expect(rolloutPercentageAt({ kind: "FIXED", percentage: 30 }, T0)).toBe(30);
		expect(rolloutPercentageAt(SCHEDULED, T0 - 1)).toBe(0);
		expect(rolloutPercentageAt(SCHEDULED, T0)).toBe(10);
		expect(rolloutPercentageAt(SCHEDULED, T0 + HOUR_MS)).toBe(50);
	});

	it("names the next change of a scheduled share, and none for a fixed one or after the last step", () => {
		expect(nextRolloutChangeAt({ kind: "FIXED", percentage: 30 }, T0)).toBeNull();
		expect(nextRolloutChangeAt(SCHEDULED, T0)).toBe(T0 + HOUR_MS);
		expect(nextRolloutChangeAt(SCHEDULED, T0 + HOUR_MS)).toBeNull();
	});

	it("finds the earliest change across rollouts", () => {
		const later: Rollout = {
			kind: "SCHEDULED",
			steps: [
				{ at: epochMs(T0 + 2 * HOUR_MS), percentage: 5 },
				{ at: epochMs(T0 + 3 * HOUR_MS), percentage: 9 },
			],
		};

		expect(earliestRolloutChange([later, { kind: "FIXED", percentage: 1 }, SCHEDULED, later], T0)).toBe(T0 + HOUR_MS);
		expect(earliestRolloutChange([{ kind: "FIXED", percentage: 1 }], T0)).toBeNull();
	});
});

describe("decision vocabulary", () => {
	it("lists the engine's steps and its own sources", () => {
		expect(DecisionStepKindSchema.options).toEqual(["KILL_SWITCH", "OVERRIDE", "RULE", "EXPERIMENT", "DEFAULT"]);
		expect(ENGINE_DECISION_SOURCES).toEqual(["KILL_SWITCH", "RULE", "EXPERIMENT", "DEFAULT"]);
	});
});
