import { bucketOf, experimentTrafficSeed, experimentVariantSeed, isWithinPercentage, rolloutSeed, variantAt } from "../bucketing";
import type { DecisionStepKind } from "../contracts/decision";
import { PERCENTAGE_MAX, PERCENTAGE_MIN, rolloutPercentageAt } from "../contracts/rollout";
import type {
	ConfigEngineResult,
	ConfigUnderEvaluation,
	DecisionTraceStep,
	EngineDecision,
	EngineNamedValue,
	EngineRule,
	FlagEngineResult,
	FlagUnderEvaluation,
	OverrideLevel,
	RuleConditionModel,
	RuleSubjectModel,
} from "./engine-model";

/** How a matched rule's share treats one subject. */
type ShareOutcome = "IN" | "OUT" | "NO_UNIT";

/** The product's vocabulary, handed to the engine once. */
export interface RuleEngineOptions<TSubject, TCondition, TAttribute extends string, TUnit extends string, TOverrideUnit extends TUnit, TOverrideSource extends string> {
	readonly subjects: RuleSubjectModel<TSubject, TUnit>;
	readonly conditions: RuleConditionModel<TSubject, TCondition, TAttribute>;
	/** Tried in order; the first level with an override for the subject decides. */
	readonly overrideLevels: readonly OverrideLevel<TOverrideUnit, TOverrideSource>[];
}

/**
 * The flag engine: the catalogue's view of one flag or config and the subject in, the value and every step that led
 * to it out. Pure: no I/O, no clock of its own (the subject carries the moment).
 *
 * - A flag: kill switch → overrides (the product's levels, in order) → rules (the first a subject matches decides,
 *   with its share) → the code default. A deployment-wide flag is decided with no subject.
 * - A config: a running experiment (traffic, then a variant) → rules → the code default.
 *
 * A share buckets the subject by the flag's rollout unit (stable, see `bucketOf`), so raising a percentage only ever
 * adds subjects; a subject without that unit (no user when signed out) is passed over by a partial share.
 *
 * **How to use:** build once per product vocabulary — `new RuleEngine({ subjects, conditions, overrideLevels })` — or
 * once per catalogue when the condition model reads it (groups); then `evaluateFlag(flag, subject)` /
 * `evaluateConfig(config, subject)`.
 * **Where to use:** the product's flag evaluation service and its "check a subject" screen; never in a hot loop that
 * could cache the result instead.
 * **Design:** Template of fixed steps with the variation behind ports (OCP: new conditions or units need no change
 * here); DIP — subject and condition reading are injected; Encapsulation — the steps are private.
 */
export class RuleEngine<TSubject, TCondition, TAttribute extends string, TUnit extends string, TOverrideUnit extends TUnit, TOverrideSource extends string> {
	/**
	 * Binds the engine to the product's vocabulary.
	 *
	 * **How to use:** `new RuleEngine({ subjects, conditions, overrideLevels })`.
	 * **Where to use:** the product's evaluator binding.
	 * **Design:** DIP — every product-specific read is a constructor argument.
	 */
	public constructor(private readonly _options: RuleEngineOptions<TSubject, TCondition, TAttribute, TUnit, TOverrideUnit, TOverrideSource>) {}

	/**
	 * Whether a feature flag is on for the subject, and why.
	 *
	 * **How to use:** `engine.evaluateFlag({ key, defaultOn, deploymentWide, rolloutUnit, killed, overrideOf, revision }, subject)`.
	 * **Where to use:** wherever the product decides a flag (bundles, guards, the check screen).
	 * **Design:** Template method — the fixed order of steps; each step is a private method (SRP).
	 */
	public evaluateFlag<TKey extends string>(
		flag: FlagUnderEvaluation<TKey, TCondition, TUnit, TOverrideUnit>,
		asked: TSubject,
	): EngineDecision<FlagEngineResult<TKey, TOverrideSource>, TAttribute> {
		const subject = flag.deploymentWide ? this._options.subjects.withoutSubject(asked) : asked;
		const { key } = flag;
		const trace: DecisionTraceStep<TAttribute>[] = [];
		if (flag.killed) {
			trace.push(this.step("KILL_SWITCH", "Kill switch", true, null, "Thrown: off for everyone"));
			return { result: { key, on: false, source: "KILL_SWITCH", revision: null, ruleId: null }, trace };
		}
		trace.push(this.step("KILL_SWITCH", "Kill switch", false, null, null));

		const override = this.overrideFor(flag, subject);
		if (override !== null) {
			trace.push(this.step("OVERRIDE", override.level.label, true, null, override.on ? "Forced on" : "Forced off"));
			return { result: { key, on: override.on, source: override.level.source, revision: null, ruleId: null }, trace };
		}
		trace.push(this.step("OVERRIDE", "Flag overrides", false, null, null));

		const revisionNumber = flag.revision?.number ?? null;
		for (const rule of flag.revision?.rules ?? []) {
			const share = this.ruleOutcome(key, rule, flag.rolloutUnit, subject, trace);
			if (share !== null) {
				const on = share === "IN";
				trace.push(this.step("RULE", rule.name, true, null, on ? "Inside the share" : "Outside the share"));
				return { result: { key, on, source: "RULE", revision: revisionNumber, ruleId: rule.id }, trace };
			}
		}

		trace.push(this.step("DEFAULT", "Code default", true, null, flag.defaultOn ? "On" : "Off"));
		return { result: { key, on: flag.defaultOn, source: "DEFAULT", revision: revisionNumber, ruleId: null }, trace };
	}

	/**
	 * The value a dynamic config gives the subject, and why.
	 *
	 * **How to use:** `engine.evaluateConfig({ key, defaultValue, rolloutUnit, revision, experiment }, subject)`.
	 * **Where to use:** wherever the product decides a config (bundles, the check screen).
	 * **Design:** Template method — experiment, then rules, then the default; each step is a private method (SRP).
	 */
	public evaluateConfig<TKey extends string, TValue>(
		config: ConfigUnderEvaluation<TKey, TCondition, TUnit, TValue>,
		subject: TSubject,
	): EngineDecision<ConfigEngineResult<TKey, TValue>, TAttribute> {
		const { key, revision } = config;
		const trace: DecisionTraceStep<TAttribute>[] = [];
		const base = { key, revision: revision?.number ?? null, experimentId: null, variant: null };

		const fromExperiment = this.experimentValue(config, subject, trace);
		if (fromExperiment !== null) {
			return {
				result: {
					...base,
					valueName: fromExperiment.name,
					value: fromExperiment.value,
					source: "EXPERIMENT",
					ruleId: null,
					experimentId: fromExperiment.experimentId,
					variant: fromExperiment.name,
				},
				trace,
			};
		}

		const values = revision?.values ?? [];
		for (const rule of revision?.rules ?? []) {
			const share = this.ruleOutcome(key, rule, config.rolloutUnit, subject, trace);
			if (share !== null) {
				const value = share === "IN" ? RuleEngine.valueNamed(values, rule.valueName) : null;
				trace.push(this.step("RULE", rule.name, true, null, value === null ? "Outside the share: the code default" : `Value ${rule.valueName}`));
				return {
					result: { ...base, valueName: value === null ? null : rule.valueName, value: value ?? config.defaultValue, source: "RULE", ruleId: rule.id },
					trace,
				};
			}
		}

		trace.push(this.step("DEFAULT", "Code default", true, null, null));
		return { result: { ...base, valueName: null, value: config.defaultValue, source: "DEFAULT", ruleId: null }, trace };
	}

	/**
	 * The first override level with an override for the subject, and its value; null when none has one.
	 *
	 * **Design:** SRP — the override step; the levels are the product's (OCP).
	 */
	private overrideFor<TKey extends string>(
		flag: FlagUnderEvaluation<TKey, TCondition, TUnit, TOverrideUnit>,
		subject: TSubject,
	): { readonly on: boolean; readonly level: OverrideLevel<TOverrideUnit, TOverrideSource> } | null {
		for (const level of this._options.overrideLevels) {
			const subjectId = this._options.subjects.unitIdOf(subject, level.unit);
			const on = subjectId === null ? null : flag.overrideOf(level.unit, subjectId);
			if (on !== null) {
				return { on, level };
			}
		}
		return null;
	}

	/**
	 * Whether a rule decides for the subject: null when it doesn't (a condition failed, or a partial share needs a
	 * unit the subject lacks; both traced), otherwise whether the subject is inside its share. A deciding rule's own
	 * trace step is the caller's, which knows what the decision means.
	 *
	 * **Design:** SRP — one rule's match and share, shared by flags and configs (no duplication).
	 */
	private ruleOutcome(key: string, rule: EngineRule<TCondition>, unit: TUnit, subject: TSubject, trace: DecisionTraceStep<TAttribute>[]): "IN" | "OUT" | null {
		const failed = rule.conditions.find((condition) => !this._options.conditions.matches(condition, subject));
		if (failed !== undefined) {
			trace.push(this.step("RULE", rule.name, false, this._options.conditions.attributeOf(failed), null));
			return null;
		}
		const share = this.shareOutcome(key, rule, unit, subject);
		if (share === "NO_UNIT") {
			trace.push(this.step("RULE", rule.name, false, null, `A share needs the subject's ${unit.toLowerCase()}`));
			return null;
		}
		return share;
	}

	/**
	 * A matched rule's share: everyone at 100%, no one at 0%, otherwise the subject's bucket (which needs its unit id).
	 *
	 * **Design:** SRP — the share step; bucketing is `bucketing.ts`'s.
	 */
	private shareOutcome(key: string, rule: EngineRule<TCondition>, unit: TUnit, subject: TSubject): ShareOutcome {
		const percentage = rolloutPercentageAt(rule.rollout, this._options.subjects.nowOf(subject));
		if (percentage >= PERCENTAGE_MAX) {
			return "IN";
		}
		if (percentage <= PERCENTAGE_MIN) {
			return "OUT";
		}
		const unitId = this._options.subjects.unitIdOf(subject, unit);
		if (unitId === null) {
			return "NO_UNIT";
		}
		return isWithinPercentage(rolloutSeed(key), unitId, percentage) ? "IN" : "OUT";
	}

	/**
	 * The experiment's value for the subject when it takes part and its variant names a value of the revision; null
	 * otherwise (traced as "Not taking part" when an experiment was there to take part in).
	 *
	 * **Design:** SRP — the experiment step.
	 */
	private experimentValue<TKey extends string, TValue>(
		config: ConfigUnderEvaluation<TKey, TCondition, TUnit, TValue>,
		subject: TSubject,
		trace: DecisionTraceStep<TAttribute>[],
	): { readonly name: string; readonly value: TValue; readonly experimentId: string } | null {
		const { experiment, revision } = config;
		const unitId = this._options.subjects.unitIdOf(subject, config.rolloutUnit);
		if (experiment === null || revision === null || unitId === null) {
			return null;
		}
		if (isWithinPercentage(experimentTrafficSeed(experiment.salt), unitId, experiment.trafficPercentage)) {
			const variant = variantAt(experiment.variants, bucketOf(experimentVariantSeed(experiment.salt), unitId));
			const value = variant === null ? null : RuleEngine.valueNamed(revision.values, variant.valueName);
			if (variant !== null && value !== null) {
				trace.push(this.step("EXPERIMENT", "Running experiment", true, null, `Variant ${variant.valueName}`));
				return { name: variant.valueName, value, experimentId: experiment.id };
			}
		}
		trace.push(this.step("EXPERIMENT", "Running experiment", false, null, "Not taking part"));
		return null;
	}

	/**
	 * The value a revision names `name`, or null.
	 *
	 * **Design:** Pure lookup (SRP); static because it reads no engine state.
	 */
	private static valueNamed<TValue>(named: readonly EngineNamedValue<TValue>[], name: string): TValue | null {
		return named.find((entry) => entry.name === name)?.value ?? null;
	}

	/**
	 * One trace step, typed with this engine's attribute vocabulary.
	 *
	 * **Design:** Factory method (SRP) so every step has the same five fields; an instance method so the attribute type
	 * is the engine's, not inferred per call.
	 */
	private step(kind: DecisionStepKind, label: string, matched: boolean, failedAttribute: TAttribute | null, detail: string | null): DecisionTraceStep<TAttribute> {
		return { step: kind, label, matched, failedAttribute, detail };
	}
}
