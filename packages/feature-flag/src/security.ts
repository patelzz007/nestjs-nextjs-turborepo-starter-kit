// What this package's tables need from the product's row-level security declarations (packages plan R5). The product
// lists these under each table; its declaration types check every name and role against its schema and rule
// vocabulary, so adding the package cannot forget its security.

/**
 * The two database roles the fragment's policies name: the API's runtime role (which reaches the catalogue only as a
 * system operation) and the analytics consumer that writes exposures and experiment results.
 */
export interface FeatureFlagDatabaseRoles<TRuntime extends string, TAnalytics extends string> {
	readonly runtime: TRuntime;
	readonly analytics: TAnalytics;
}

/** Only a system operation reaches the table (every role). */
export interface FeatureFlagSystemPolicy {
	readonly name: string;
	readonly rule: "system";
}

/** Only a system operation running as the runtime role reaches the table. */
export interface FeatureFlagRuntimeSystemPolicy<TRuntime extends string> {
	readonly name: string;
	readonly rule: "system";
	readonly to: TRuntime;
}

/** The analytics consumer reads and writes the table on its own (no system operation). */
export interface FeatureFlagAnalyticsPolicy<TAnalytics extends string> {
	readonly name: string;
	readonly rule: "roleAll";
	readonly to: TAnalytics;
}

/** The analytics consumer reads the table's live rows only. */
export interface FeatureFlagAnalyticsReadPolicy<TAnalytics extends string> {
	readonly name: string;
	readonly rule: "roleRead";
	readonly to: TAnalytics;
	readonly where: { readonly column: "isDeleted"; readonly equals: false };
}

/** A table the API writes as a system operation and the analytics consumer reads and writes. */
type SharedWithAnalytics<TRuntime extends string, TAnalytics extends string> = readonly (FeatureFlagRuntimeSystemPolicy<TRuntime> | FeatureFlagAnalyticsPolicy<TAnalytics>)[];

/** Every fragment table's policies, by the model's name in camelCase (`flagRevision` → `FlagRevision`). */
export interface FeatureFlagTablePolicies<TRuntime extends string, TAnalytics extends string> {
	readonly featureFlagCatalogVersion: readonly FeatureFlagSystemPolicy[];
	readonly featureFlagKillSwitch: readonly FeatureFlagSystemPolicy[];
	readonly flagRevision: readonly FeatureFlagSystemPolicy[];
	readonly flagGroup: readonly FeatureFlagSystemPolicy[];
	readonly flagGroupMember: readonly FeatureFlagSystemPolicy[];
	readonly featureFlagExposure: SharedWithAnalytics<TRuntime, TAnalytics>;
	readonly featureFlagExposureDaily: SharedWithAnalytics<TRuntime, TAnalytics>;
	readonly experiment: readonly (FeatureFlagRuntimeSystemPolicy<TRuntime> | FeatureFlagAnalyticsReadPolicy<TAnalytics>)[];
	readonly experimentMetricEvent: SharedWithAnalytics<TRuntime, TAnalytics>;
	readonly experimentResult: SharedWithAnalytics<TRuntime, TAnalytics>;
}

/**
 * The fragment's row-level security: the catalogue (kill switches, revisions, groups, its version) is reachable only
 * through the product's feature-flag system operations; exposures, metric events and results are written by the API
 * as a system operation and read and written by the analytics consumer; experiments are read (live ones) by the
 * analytics consumer.
 *
 * **How to use:** `const FLAG_POLICIES = featureFlagTablePolicies({ runtime: "app_runtime", analytics: "analytics_consumer" })`,
 * then `FlagRevision: FLAG_POLICIES.flagRevision` (and the other nine) in the product's table policies.
 * **Where to use:** the product's RLS declarations, once.
 * **Design:** Factory (SRP) parameterised by the product's role names (DIP: the kit never names a product role); the
 * typed result makes a missing table a compile error in the product.
 */
export function featureFlagTablePolicies<TRuntime extends string, TAnalytics extends string>(
	roles: FeatureFlagDatabaseRoles<TRuntime, TAnalytics>,
): FeatureFlagTablePolicies<TRuntime, TAnalytics> {
	const { runtime, analytics } = roles;
	return {
		featureFlagCatalogVersion: [{ name: "feature_flag_catalog_version_bypass", rule: "system" }],
		featureFlagKillSwitch: [{ name: "feature_flag_kill_switch_bypass", rule: "system" }],
		flagRevision: [{ name: "flag_revision_bypass", rule: "system" }],
		flagGroup: [{ name: "flag_group_bypass", rule: "system" }],
		flagGroupMember: [{ name: "flag_group_member_bypass", rule: "system" }],
		featureFlagExposure: [
			{ name: "feature_flag_exposure_bypass", rule: "system", to: runtime },
			{ name: "feature_flag_exposures_analytics_consumer", rule: "roleAll", to: analytics },
		],
		featureFlagExposureDaily: [
			{ name: "feature_flag_exposure_daily_bypass", rule: "system", to: runtime },
			{ name: "feature_flag_exposure_dailies_analytics_consumer", rule: "roleAll", to: analytics },
		],
		experiment: [
			{ name: "experiment_bypass", rule: "system", to: runtime },
			{ name: "experiments_analytics_consumer_select", rule: "roleRead", to: analytics, where: { column: "isDeleted", equals: false } },
		],
		experimentMetricEvent: [
			{ name: "experiment_metric_event_bypass", rule: "system", to: runtime },
			{ name: "experiment_metric_events_analytics_consumer", rule: "roleAll", to: analytics },
		],
		experimentResult: [
			{ name: "experiment_result_bypass", rule: "system", to: runtime },
			{ name: "experiment_results_analytics_consumer", rule: "roleAll", to: analytics },
		],
	};
}
