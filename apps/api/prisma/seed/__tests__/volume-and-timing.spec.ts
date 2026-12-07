import { describe, expect, it } from "vitest";

import { DEVELOPMENT_SEED_BASELINE_MS, describeSeedTime, judgeSeedTime, SEED_TIME_BUDGET_FACTOR } from "../seed-timing";
import { BASE_SEED_VOLUME, SEED_VOLUME, SEED_VOLUME_MULTIPLIER } from "../volume";

describe("seed volume (P-06)", () => {
	it("writes the owner's 10× on every generated table", () => {
		expect(SEED_VOLUME_MULTIPLIER).toBe(10);
		for (const [table, base] of Object.entries(BASE_SEED_VOLUME)) {
			expect(
				Object.entries(SEED_VOLUME)
					.find(([name]) => name === table)
					?.at(1),
				table,
			).toBe(base * SEED_VOLUME_MULTIPLIER);
		}
	});
});

describe("seed time budget (Q-5)", () => {
	const budget = DEVELOPMENT_SEED_BASELINE_MS * SEED_TIME_BUDGET_FACTOR;

	it("accepts a run up to 3× the baseline, and says so", () => {
		const timing = judgeSeedTime(budget);
		expect(timing).toStrictEqual({ elapsedMs: budget, budgetMs: budget, withinBudget: true });
		expect(describeSeedTime(timing)).toBe("⏱️  Seed took 348 s — within the 348 s budget (3× the pre-volume baseline)");
	});

	it("fails a run over the budget", () => {
		const timing = judgeSeedTime(budget + 1);
		expect(timing.withinBudget).toBe(false);
		expect(describeSeedTime(timing)).toContain("OVER");
	});

	it("takes another baseline and factor when given", () => {
		expect(judgeSeedTime(5, 2, 2).withinBudget).toBe(false);
	});
});
