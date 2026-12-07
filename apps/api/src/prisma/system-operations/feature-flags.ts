import { runtime, tables, type SystemOperationGroup } from "./definition";

/** The feature-flags context's RLS-bypassing operations (ADR 087): read, write, evaluate, and the scheduled maintenance (A-11). */
export const FEATURE_FLAGS_SYSTEM_OPERATIONS = {
	"feature_flags.read": runtime(
		"Platform staff with a FEATURE_FLAG / FEATURE_FLAG_GROUP / DYNAMIC_CONFIG / EXPERIMENT read permission: the flags, configs, revisions, overrides, groups, exposure sums and experiments, with the names of the people, tenants and locations they mention (ADR 087)",
		tables(
			"FeatureFlagCatalogVersion",
			"FeatureFlagKillSwitch",
			"FlagRevision",
			"FeatureFlagOverride",
			"FlagGroup",
			"FlagGroupMember",
			"FeatureFlagExposureDaily",
			"FeatureFlagExposure",
			"Experiment",
			"ExperimentResult",
			"ExperimentMetricEvent",
			"User",
			"Tenant",
			"Location",
		),
	),
	"feature_flags.write": runtime(
		"Platform staff with an UPDATE or APPROVE permission on flags, groups, configs or experiments: write a revision, decide a pending one, throw a kill switch, set an override, change a group or an experiment, with a reason; the subject named is checked to exist (ADR 087)",
		tables(
			"FeatureFlagCatalogVersion",
			"FeatureFlagKillSwitch",
			"FlagRevision",
			"FeatureFlagOverride",
			"FlagGroup",
			"FlagGroupMember",
			"Experiment",
			"User",
			"Tenant",
			"Location",
		),
	),
	"feature_flags.evaluate": runtime(
		"Any caller of a bundle, a till's or the API's own flag check: the catalogue (version, kill switches, live revisions, overrides, groups, running experiments), nothing else (ADR 087)",
		tables("FeatureFlagCatalogVersion", "FeatureFlagKillSwitch", "FlagRevision", "FeatureFlagOverride", "FlagGroup", "FlagGroupMember", "Experiment"),
	),
	"queue.feature_flags.maintenance": runtime(
		"BullMQ worker, every minute: expire pending revisions past their week, and raise the catalogue version when a scheduled rollout reaches a step (ADR 087)",
		tables("FeatureFlagCatalogVersion", "FlagRevision"),
	),
} satisfies SystemOperationGroup;
