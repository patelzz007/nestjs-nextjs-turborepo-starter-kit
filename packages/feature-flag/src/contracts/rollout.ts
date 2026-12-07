import { z } from "zod";

import { EpochMsSchema } from "@kit/core/contracts";

// ── Rollouts (GLOSSARY: scheduled rollout) ───────────────────────────────────────────────────────
// A rule's share of the subjects it matches: one fixed percentage, or steps at set times worked out from the clock.
// Zod only, so a browser form and the server read the same shape.

/** The smallest share: no one. */
export const PERCENTAGE_MIN = 0;
/** The largest share: everyone. */
export const PERCENTAGE_MAX = 100;
/** Fewest steps a scheduled rollout holds (one step is a fixed share). */
export const SCHEDULE_MIN_STEPS = 2;
/** Most steps one scheduled rollout holds. */
export const SCHEDULE_MAX_STEPS = 10;

/** A whole percentage, 0–100. */
export const PercentageSchema = z.number().int().min(PERCENTAGE_MIN).max(PERCENTAGE_MAX);

// Open objects: they come back inside responses.
export const RolloutStepSchema = z.object({ at: EpochMsSchema, percentage: PercentageSchema });
export type RolloutStep = z.output<typeof RolloutStepSchema>;

/**
 * Whether each step comes strictly after the one before it.
 *
 * **Design:** SRP — the one ordering check the scheduled-rollout schema refines with.
 */
function stepsAscend(steps: readonly RolloutStep[]): boolean {
	let previousAt = Number.NEGATIVE_INFINITY;
	for (const step of steps) {
		if (step.at <= previousAt) {
			return false;
		}
		previousAt = step.at;
	}
	return true;
}

/**
 * A rule's share of matching subjects. FIXED: one percentage. SCHEDULED: steps at set times; before the first step the
 * share is 0, then each step's share holds until the next.
 */
export const RolloutSchema = z.discriminatedUnion("kind", [
	z.object({ kind: z.literal("FIXED"), percentage: PercentageSchema }),
	z
		.object({ kind: z.literal("SCHEDULED"), steps: z.array(RolloutStepSchema).min(SCHEDULE_MIN_STEPS).max(SCHEDULE_MAX_STEPS) })
		.refine((rollout) => stepsAscend(rollout.steps), {
			error: "Each step must come after the one before it",
			path: ["steps"],
		}),
]);
export type Rollout = z.output<typeof RolloutSchema>;
/** A rollout as a form holds it before parsing. */
export type RolloutInput = z.input<typeof RolloutSchema>;

/**
 * The share a rollout lets in at `now`.
 *
 * **How to use:** `rolloutPercentageAt(rule.rollout, subject.now)`, then bucket the subject against it.
 * **Where to use:** the rule engine, and any screen that shows a rule's current share.
 * **Design:** Pure function (SRP); the exhaustive switch makes a new rollout kind a compile error here (OCP at the
 * type level).
 */
export function rolloutPercentageAt(rollout: Rollout, now: number): number {
	switch (rollout.kind) {
		case "FIXED":
			return rollout.percentage;
		case "SCHEDULED":
			return rollout.steps.reduce((share, step) => (step.at <= now ? step.percentage : share), PERCENTAGE_MIN);
	}
}

/**
 * The next time a rollout's share changes after `now`, or null when it no longer will.
 *
 * **How to use:** `nextRolloutChangeAt(rule.rollout, now)`; a cache of decisions expires at the earliest of these.
 * **Where to use:** decision caches and bundle expiry.
 * **Design:** Pure function (SRP).
 */
export function nextRolloutChangeAt(rollout: Rollout, now: number): number | null {
	if (rollout.kind === "FIXED") {
		return null;
	}
	return rollout.steps.find((step) => step.at > now)?.at ?? null;
}

/**
 * The earliest time after `now` any of these rollouts changes its share, or null when none will.
 *
 * **How to use:** `earliestRolloutChange(rules.map((rule) => rule.rollout), now)`.
 * **Where to use:** when a set of decisions (a bundle) must say how long it stays true.
 * **Design:** Pure function composed from {@link nextRolloutChangeAt} (SRP, no duplication).
 */
export function earliestRolloutChange(rollouts: Iterable<Rollout>, now: number): number | null {
	let earliest: number | null = null;
	for (const rollout of rollouts) {
		const next = nextRolloutChangeAt(rollout, now);
		if (next !== null && (earliest === null || next < earliest)) {
			earliest = next;
		}
	}
	return earliest;
}
