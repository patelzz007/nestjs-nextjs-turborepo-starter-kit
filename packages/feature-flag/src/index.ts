// Feature flags, dynamic configs and experiments: stable percentage buckets, the generic rule engine (kill switch →
// override levels → rules and share → default; experiments for configs), the fragment's security declarations, its
// seed builders and the model fragment (`./prisma`). Rollouts and the decision vocabulary are in `./contracts`
// (zod only). Which flags and configs exist, the conditions a rule may check, the subject and its units, the
// override levels and who may change them stay in the product.

export { BUCKETS, bucketOf, experimentTrafficSeed, experimentVariantSeed, isWithinPercentage, rolloutSeed, variantAt } from "./bucketing";
export { attributesRead, type ConditionWalk } from "./engine/attributes-read";
export type {
	ConfigEngineResult,
	ConfigUnderEvaluation,
	DecisionTraceStep,
	EngineConfigRule,
	EngineDecision,
	EngineNamedValue,
	EngineRule,
	EngineVariant,
	FlagEngineResult,
	FlagUnderEvaluation,
	OverrideLevel,
	RuleConditionModel,
	RuleSubjectModel,
} from "./engine/engine-model";
export { RuleEngine, type RuleEngineOptions } from "./engine/rule-engine";
export {
	experimentResultSeedRows,
	experimentSeedRow,
	InvalidExperimentSeedError,
	type ExperimentResultSeedRow,
	type ExperimentResultsSeed,
	type ExperimentSeed,
	type ExperimentSeedLifecycle,
	type ExperimentSeedRow,
	type TreatmentOutcomeSeed,
	type VariantOutcomeSeed,
} from "./seed";
export {
	featureFlagTablePolicies,
	type FeatureFlagAnalyticsPolicy,
	type FeatureFlagAnalyticsReadPolicy,
	type FeatureFlagDatabaseRoles,
	type FeatureFlagRuntimeSystemPolicy,
	type FeatureFlagSystemPolicy,
	type FeatureFlagTablePolicies,
} from "./security";
