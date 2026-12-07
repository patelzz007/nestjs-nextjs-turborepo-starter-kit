// ============================================
// prisma/seed/seed-timing.ts - the development seed's time budget (plan item P-06, owner decision Q-5)
// ============================================
// The seed grew 10× (volume.ts). The owner capped its run time at 3× what it took before (measured 2026-12-04:
// 1 min 56 s for `development` on a local Postgres), so a slow-down is caught instead of creeping in.

/** The `development` seed's run time before P-06, in milliseconds (1 min 56 s). */
export const DEVELOPMENT_SEED_BASELINE_MS = 116_000;

/** How many times the baseline the seed may take (Q-5). */
export const SEED_TIME_BUDGET_FACTOR = 3;

/** Milliseconds in a second, for the printed duration. */
const MS_PER_SECOND = 1_000;

/**
 * A finished seed run measured against its budget.
 *
 * **Design:** a read-only value object (encapsulation).
 */
export interface SeedTiming {
	readonly elapsedMs: number;
	readonly budgetMs: number;
	readonly withinBudget: boolean;
}

/**
 * The seed run's time judged against `budgetFactor` × `baselineMs`.
 *
 * **How to use:** `const timing = judgeSeedTime(Date.now() - startedAt)`; fail the run when `!timing.withinBudget`.
 * **Where to use:** the seed entry point after the `development` scenario; the spec.
 * **Design:** pure function (SRP — judgement only; the clock is read by the caller, DIP).
 */
export function judgeSeedTime(elapsedMs: number, baselineMs: number = DEVELOPMENT_SEED_BASELINE_MS, budgetFactor: number = SEED_TIME_BUDGET_FACTOR): SeedTiming {
	const budgetMs = baselineMs * budgetFactor;
	return { elapsedMs, budgetMs, withinBudget: elapsedMs <= budgetMs };
}

/**
 * One line for the seed log: the time taken and the budget.
 *
 * **How to use:** `seedLog(describeSeedTime(timing))`.
 * **Where to use:** the seed entry point.
 * **Design:** SRP — formatting only.
 */
export function describeSeedTime(timing: SeedTiming): string {
	const seconds = (milliseconds: number): string => `${String(Math.round(milliseconds / MS_PER_SECOND))} s`;
	const verdict = timing.withinBudget ? "within" : "OVER";
	return `⏱️  Seed took ${seconds(timing.elapsedMs)} — ${verdict} the ${seconds(timing.budgetMs)} budget (${String(SEED_TIME_BUDGET_FACTOR)}× the pre-volume baseline)`;
}
