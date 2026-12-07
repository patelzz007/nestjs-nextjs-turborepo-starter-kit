import type { DecisionStepKind, EngineDecisionSource } from "../contracts/decision";
import type { Rollout } from "../contracts/rollout";

// ── What the rule engine reads and answers ───────────────────────────────────────────────────────
// The engine is generic over the product's vocabulary: its subject (who and where), its conditions and their
// attributes, its rollout units (user, store, device, …) and its override levels. These are the ports it reads them
// through and the shapes it answers with.

/**
 * How the engine reads the product's subject.
 *
 * **Design:** Port (DIP) — the engine never knows the subject's fields; ISP — only the three reads it needs.
 */
export interface RuleSubjectModel<TSubject, TUnit extends string> {
	/** The subject's id for a rollout unit, or null when it has none (a signed-out visitor has no user). */
	unitIdOf(subject: TSubject, unit: TUnit): string | null;
	/** The moment of the decision, epoch milliseconds: scheduled rollouts read it. */
	nowOf(subject: TSubject): number;
	/** The same moment and place with no person, store or device: how a deployment-wide flag is decided. */
	withoutSubject(subject: TSubject): TSubject;
}

/**
 * How the engine reads the product's conditions.
 *
 * **Design:** Port (DIP) / Strategy — matching is the product's (its attributes, its groups), the engine only asks;
 * ISP — matching and naming, nothing else.
 */
export interface RuleConditionModel<TSubject, TCondition, TAttribute extends string> {
	/** Whether one condition holds for the subject (a missing fact never matches). */
	matches(condition: TCondition, subject: TSubject): boolean;
	/** The attribute a condition checks, named in the trace when it fails. */
	attributeOf(condition: TCondition): TAttribute;
}

/** One override level, in the order they are tried (the first that has an override for the subject decides). */
export interface OverrideLevel<TOverrideUnit extends string, TOverrideSource extends string> {
	/** The rollout unit an override at this level names (`USER`, `LOCATION`, …). */
	readonly unit: TOverrideUnit;
	/** The decision source the level reports (`OVERRIDE_USER`, …). */
	readonly source: TOverrideSource;
	/** The trace label (`User override`). */
	readonly label: string;
}

/** A rule: all its conditions must match, then its share decides. */
export interface EngineRule<TCondition> {
	/** Stable across revisions, so a recorded decision names the rule that made it. */
	readonly id: string;
	readonly name: string;
	readonly conditions: readonly TCondition[];
	readonly rollout: Rollout;
}

/** A dynamic config rule: the named value it gives the subjects it lets in. */
export interface EngineConfigRule<TCondition> extends EngineRule<TCondition> {
	readonly valueName: string;
}

/** A named value of a dynamic config revision. */
export interface EngineNamedValue<TValue> {
	readonly name: string;
	readonly value: TValue;
}

/** One variant of an experiment: the named value it gives and its share of the taking-part subjects. */
export interface EngineVariant {
	readonly valueName: string;
	readonly allocation: number;
}

/** Everything the engine reads to decide one feature flag. */
export interface FlagUnderEvaluation<TKey extends string, TCondition, TUnit extends string, TOverrideUnit extends string> {
	readonly key: TKey;
	/** The code default: the value when no rule decides. */
	readonly defaultOn: boolean;
	/** Decided for no one in particular (the same for every subject of a deployment). */
	readonly deploymentWide: boolean;
	/** What a share buckets by. */
	readonly rolloutUnit: TUnit;
	/** The kill switch is thrown: off for everyone. */
	readonly killed: boolean;
	/** The override at one level for one subject id: on, off, or null when there is none. */
	overrideOf(unit: TOverrideUnit, subjectId: string): boolean | null;
	/** The live revision, or null when the flag has none (the code default decides). */
	readonly revision: { readonly number: number; readonly rules: readonly EngineRule<TCondition>[] } | null;
}

/** Everything the engine reads to decide one dynamic config. */
export interface ConfigUnderEvaluation<TKey extends string, TCondition, TUnit extends string, TValue> {
	readonly key: TKey;
	readonly defaultValue: TValue;
	readonly rolloutUnit: TUnit;
	/** The live revision, or null when the config has none (the code default decides). */
	readonly revision: {
		readonly number: number;
		readonly values: readonly EngineNamedValue<TValue>[];
		readonly rules: readonly EngineConfigRule<TCondition>[];
	} | null;
	/** The experiment running on this config, or null. */
	readonly experiment: {
		readonly id: string;
		readonly salt: string;
		readonly trafficPercentage: number;
		readonly variants: readonly EngineVariant[];
	} | null;
}

/** One step of an explained decision. */
export interface DecisionTraceStep<TAttribute extends string> {
	readonly step: DecisionStepKind;
	readonly label: string;
	readonly matched: boolean;
	/** Why a rule didn't match: its first condition that failed. */
	readonly failedAttribute: TAttribute | null;
	readonly detail: string | null;
}

/** Whether a flag is on, and what decided it. */
export interface FlagEngineResult<TKey extends string, TOverrideSource extends string> {
	readonly key: TKey;
	readonly on: boolean;
	readonly source: Exclude<EngineDecisionSource, "EXPERIMENT"> | TOverrideSource;
	/** The live revision that decided (null: no revision, or the kill switch / an override decided). */
	readonly revision: number | null;
	readonly ruleId: string | null;
}

/** The value a config gives, and what decided it. */
export interface ConfigEngineResult<TKey extends string, TValue> {
	readonly key: TKey;
	/** The named value given (null: the code default). */
	readonly valueName: string | null;
	readonly value: TValue;
	readonly source: Exclude<EngineDecisionSource, "KILL_SWITCH">;
	readonly revision: number | null;
	readonly ruleId: string | null;
	readonly experimentId: string | null;
	readonly variant: string | null;
}

/** A decision and every step that led to it. */
export interface EngineDecision<TResult, TAttribute extends string> {
	readonly result: TResult;
	readonly trace: readonly DecisionTraceStep<TAttribute>[];
}
