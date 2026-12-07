# `@kit/feature-flag`

Feature flags, dynamic configs and experiments:

- **Stable buckets.** An FNV-1a hash of a seed and the subject's id. Raising a percentage only ever adds subjects, and an experiment keeps each subject's variant.
- **The rule engine.** `RuleEngine` is pure and generic over the product's vocabulary.
  - A flag: kill switch → override levels (the product's, in its order) → rules (the first a subject matches decides, with its fixed or scheduled share) → the code default. Deployment-wide flags are decided with no subject.
  - A config: a running experiment (traffic, then variant) → rules → the code default.
  - Every decision comes with its explained trace.
- **Rollouts and the decision vocabulary**, in `./contracts` (zod only, browser-safe).
- **Security declarations** for the fragment's tables, bound to the product's role names.
- **Seed builders** that fill every column consistently.
- **The model fragment.**

|                         |                                                                    |
| ----------------------- | ------------------------------------------------------------------ |
| **Runtime**             | Any (pure functions); the fragment is read by `db:schema`          |
| **Licence**             | MIT. `"private": true` until the first publish (decision P4)       |
| **Dependencies**        | `@kit/core`; peer `zod`                                            |
| **Forbidden consumers** | None (framework-free; `./contracts` is safe in a browser bundle)   |

## Public exports

| Entry | What it gives |
| --- | --- |
| `@kit/feature-flag` | Bucketing (`BUCKETS`, `bucketOf`, `isWithinPercentage`, `rolloutSeed`, `experimentTrafficSeed`, `experimentVariantSeed`, `variantAt`). The engine: `RuleEngine`, its ports `RuleSubjectModel`, `RuleConditionModel` and `OverrideLevel`, its inputs `FlagUnderEvaluation` / `ConfigUnderEvaluation`, and its results `FlagEngineResult`, `ConfigEngineResult`, `DecisionTraceStep` and `EngineDecision`. `attributesRead` with `ConditionWalk`. Security: `featureFlagTablePolicies`. Seeds: `experimentSeedRow`, `experimentResultSeedRows`, `InvalidExperimentSeedError` |
| `@kit/feature-flag/contracts` | `RolloutSchema`, `RolloutStepSchema`, `PercentageSchema`, `PERCENTAGE_MIN/MAX`, `SCHEDULE_MIN/MAX_STEPS`, `rolloutPercentageAt`, `nextRolloutChangeAt`, `earliestRolloutChange`, `DecisionStepKindSchema`, `ENGINE_DECISION_SOURCES` |
| `@kit/feature-flag/prisma` | The model fragment: `FeatureFlagCatalogVersion`, `FeatureFlagKillSwitch`, `FlagRevision`, `FlagGroup`, `FlagGroupMember`, `FeatureFlagExposure`, `FeatureFlagExposureDaily`, `Experiment`, `ExperimentMetricEvent`, `ExperimentResult` and their enums |

## Plugging in the engine

| Port | The product supplies |
| --- | --- |
| `RuleSubjectModel` | `unitIdOf(subject, unit)`, `nowOf(subject)`, `withoutSubject(subject)` |
| `RuleConditionModel` | `matches(condition, subject)` (its attributes, its groups), `attributeOf(condition)` |
| `overrideLevels` | `[{ unit: "USER", source: "OVERRIDE_USER", label: "User override" }, …]`, in the order they are tried |
| per call | The flag's definition (default, deployment-wide, rollout unit), whether it is killed, `overrideOf(unit, id)`, its live revision; for a config, its values, rules and running experiment |

## Required models

Include the fragment with `// @fragment @kit/feature-flag`. It needs the product's `enum FlagRolloutUnit` (the kinds of subject a flag is decided per) and `enum FlagDecisionSource` (`KILL_SWITCH`, one `OVERRIDE_<unit>` per override level, `RULE`, `EXPERIMENT`, `DEFAULT`). Overrides stay a product table: they name the product's users, stores and tenants. List `featureFlagTablePolicies({ runtime, analytics })` under the ten fragment tables in the product's RLS declarations.

## What stays in the product

The flag and config registries, the condition vocabulary and its matcher, the subject and its facts, the override table and levels, the catalogue loader and cache, permissions and the admin screens.

## Tests

Unit tests in `__tests__/`, 100% on all four coverage metrics (R11). Every declaration is documented under `workspace/require-design-doc`.
