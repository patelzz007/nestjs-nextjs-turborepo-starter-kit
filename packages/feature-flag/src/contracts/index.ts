// @kit/feature-flag/contracts — zod only, safe in a browser bundle: rollouts (fixed and scheduled shares) and the
// engine's decision vocabulary.

export { DecisionStepKindSchema, ENGINE_DECISION_SOURCES, type DecisionStepKind, type EngineDecisionSource } from "./decision";
export {
	earliestRolloutChange,
	nextRolloutChangeAt,
	PERCENTAGE_MAX,
	PERCENTAGE_MIN,
	PercentageSchema,
	rolloutPercentageAt,
	RolloutSchema,
	RolloutStepSchema,
	SCHEDULE_MAX_STEPS,
	SCHEDULE_MIN_STEPS,
	type Rollout,
	type RolloutInput,
	type RolloutStep,
} from "./rollout";
