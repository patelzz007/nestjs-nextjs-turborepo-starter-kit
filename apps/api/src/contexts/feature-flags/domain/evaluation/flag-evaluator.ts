import {
	DYNAMIC_CONFIG_REGISTRY,
	FEATURE_FLAG_REGISTRY,
	type Condition,
	type ConditionAttribute,
	type ConfigResult,
	type DecisionTraceStep,
	type DynamicConfigKey,
	type FeatureFlagKey,
	type FlagResult,
	type Rollout,
	type RolloutUnit,
} from "@workspace/shared";

import { attributesRead, RuleEngine, type OverrideLevel, type RuleConditionModel, type RuleSubjectModel } from "@kit/feature-flag";
import { earliestRolloutChange } from "@kit/feature-flag/contracts";

import type { CatalogIndex } from "../catalog/catalog-index";
import type { CatalogOverride } from "../catalog/flag-catalog";
import { matchesCondition } from "./condition-matcher";
import { unitIdOf, withoutSubject, type EvaluationSubject } from "./evaluation-subject";

// ── The flag engine binding (ADR 087) ────────────────────────────────────────────────────────────
// `@kit/feature-flag`'s `RuleEngine` decides (kill switch → overrides → rules and share → default for a flag; a
// running experiment → rules → default for a config). This file is this product's vocabulary for it: the subject's
// units, the conditions and groups (read from the catalogue's index), and the override levels user → location →
// tenant.

export interface FlagDecision {
	readonly result: FlagResult;
	readonly trace: readonly DecisionTraceStep[];
}

export interface ConfigDecision {
	readonly result: ConfigResult;
	readonly trace: readonly DecisionTraceStep[];
}

type OverrideUnit = CatalogOverride["unit"];
type OverrideSource = Extract<FlagResult["source"], `OVERRIDE_${string}`>;
type ApiRuleEngine = RuleEngine<EvaluationSubject, Condition, ConditionAttribute, RolloutUnit, OverrideUnit, OverrideSource>;

/** The override levels, tried in this order: the person's, then their store's, then their tenant's. */
const OVERRIDE_LEVELS: readonly OverrideLevel<OverrideUnit, OverrideSource>[] = [
	{ unit: "USER", source: "OVERRIDE_USER", label: "User override" },
	{ unit: "LOCATION", source: "OVERRIDE_LOCATION", label: "Location override" },
	{ unit: "TENANT", source: "OVERRIDE_TENANT", label: "Tenant override" },
];

/** How the engine reads this product's subject. */
const SUBJECTS: RuleSubjectModel<EvaluationSubject, RolloutUnit> = {
	unitIdOf,
	nowOf: (subject: EvaluationSubject): number => subject.now,
	withoutSubject,
};

/**
 * This product's conditions for the engine, reading groups from one catalogue index.
 *
 * **How to use:** `new CatalogConditions(index)` as the engine's `conditions`.
 * **Where to use:** this binding only.
 * **Design:** Adapter — `matchesCondition` (and the index it needs) shaped as the kit's `RuleConditionModel` port (DIP).
 */
class CatalogConditions implements RuleConditionModel<EvaluationSubject, Condition, ConditionAttribute> {
	/**
	 * Binds the conditions to the catalogue they read groups from.
	 *
	 * **How to use:** `new CatalogConditions(index)`.
	 * **Where to use:** `engineFor` only.
	 * **Design:** Constructor injection (DIP).
	 */
	public constructor(private readonly index: CatalogIndex) {}

	/**
	 * Whether one condition holds for the subject.
	 *
	 * **How to use:** called by the engine.
	 * **Where to use:** the engine only.
	 * **Design:** Delegation to `matchesCondition` (SRP: matching stays in condition-matcher.ts).
	 */
	public matches(condition: Condition, subject: EvaluationSubject): boolean {
		return matchesCondition(condition, subject, this.index);
	}

	/**
	 * The attribute a condition checks.
	 *
	 * **How to use:** called by the engine for a failed condition.
	 * **Where to use:** the engine only.
	 * **Design:** Accessor (SRP).
	 */
	public attributeOf(condition: Condition): ConditionAttribute {
		return condition.attribute;
	}
}

/** One engine per catalogue index: the index is built once per catalogue version, and so is its engine. */
const ENGINES = new WeakMap<CatalogIndex, ApiRuleEngine>();

/**
 * The engine bound to this catalogue index.
 *
 * **Design:** Memoised factory (SRP); a `WeakMap`, so an old catalogue's engine goes with it.
 */
function engineFor(index: CatalogIndex): ApiRuleEngine {
	const cached = ENGINES.get(index);
	if (cached !== undefined) {
		return cached;
	}
	const engine: ApiRuleEngine = new RuleEngine({ subjects: SUBJECTS, conditions: new CatalogConditions(index), overrideLevels: OVERRIDE_LEVELS });
	ENGINES.set(index, engine);
	return engine;
}

/**
 * Whether a feature flag is on for the subject (for no one in particular, when it is deployment-wide), and why.
 *
 * **How to use:** `evaluateFlag(key, index, subject)`.
 * **Where to use:** the flag evaluation service.
 * **Design:** Adapter — the registry and the catalogue index shaped as the kit engine's `FlagUnderEvaluation`.
 */
export function evaluateFlag(key: FeatureFlagKey, index: CatalogIndex, asked: EvaluationSubject): FlagDecision {
	const definition = FEATURE_FLAG_REGISTRY[key];
	return engineFor(index).evaluateFlag(
		{
			key,
			defaultOn: definition.defaultOn,
			deploymentWide: definition.deploymentWide,
			rolloutUnit: definition.rolloutUnit,
			killed: index.isKilled(key),
			overrideOf: (unit: OverrideUnit, subjectId: string): boolean | null => index.override(key, unit, subjectId),
			revision: index.flagRevision(key),
		},
		asked,
	);
}

/**
 * The value a dynamic config gives the subject, and why.
 *
 * **How to use:** `evaluateConfig(key, index, subject)`.
 * **Where to use:** the flag evaluation service.
 * **Design:** Adapter — the registry and the catalogue index shaped as the kit engine's `ConfigUnderEvaluation`.
 */
export function evaluateConfig(key: DynamicConfigKey, index: CatalogIndex, subject: EvaluationSubject): ConfigDecision {
	const definition = DYNAMIC_CONFIG_REGISTRY[key];
	const revision = index.configRevision(key);
	return engineFor(index).evaluateConfig(
		{
			key,
			defaultValue: definition.defaultValue,
			rolloutUnit: definition.rolloutUnit,
			revision: revision === null ? null : { number: revision.number, values: revision.content.values, rules: revision.content.rules },
			experiment: index.runningExperiment(key),
		},
		subject,
	);
}

/**
 * The facts the rules of these flags and configs read (so only those are looked up), groups of conditions included.
 *
 * **How to use:** `requiredAttributes(index, flagKeys, configKeys)`.
 * **Where to use:** the flag evaluation service, before looking up subject facts.
 * **Design:** Adapter over the kit's `attributesRead`; a `FLAG_GROUP` condition opens its group's conditions.
 */
export function requiredAttributes(index: CatalogIndex, flags: readonly FeatureFlagKey[], configs: readonly DynamicConfigKey[]): ReadonlySet<ConditionAttribute> {
	const conditionLists: (readonly Condition[])[] = [
		...flags.flatMap((key) => (index.flagRevision(key)?.rules ?? []).map((rule) => rule.conditions)),
		...configs.flatMap((key) => (index.configRevision(key)?.content.rules ?? []).map((rule) => rule.conditions)),
	];
	return attributesRead(conditionLists, {
		attributeOf: (condition: Condition): ConditionAttribute => condition.attribute,
		nestedConditionsOf: (condition: Condition): readonly Condition[] => {
			if (condition.attribute !== "FLAG_GROUP") {
				return [];
			}
			const group = index.group(condition.groupKey);
			return group?.kind === "CONDITIONS" ? group.conditions : [];
		},
	});
}

/**
 * The earliest time after `now` a scheduled rollout of these flags or configs changes its share, or null.
 *
 * **How to use:** `nextChangeAt(index, flagKeys, configKeys, now)`.
 * **Where to use:** bundle expiry.
 * **Design:** Adapter over the kit's `earliestRolloutChange`.
 */
export function nextChangeAt(index: CatalogIndex, flags: readonly FeatureFlagKey[], configs: readonly DynamicConfigKey[], now: number): number | null {
	const rollouts: Rollout[] = [
		...flags.flatMap((key) => (index.flagRevision(key)?.rules ?? []).map((rule) => rule.rollout)),
		...configs.flatMap((key) => (index.configRevision(key)?.content.rules ?? []).map((rule) => rule.rollout)),
	];
	return earliestRolloutChange(rollouts, now);
}
