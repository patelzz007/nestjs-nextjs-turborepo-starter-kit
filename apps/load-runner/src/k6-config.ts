// ============================================
// k6-config.ts — the file the k6 script reads: one run's plan
// ============================================
// Pure function (no I/O): a queued job in, the k6 configuration out — the target, the stages of
// its shape, the scenario weights and the load-test users.

import { LOAD_TEST_SCENARIOS, loadTestStages, LoadTestScenarioSchema, type LoadTestJob, type LoadTestScenario, type LoadTestStage } from "@workspace/shared";

/** What `k6-script.ts` reads (`open(__ENV.LOAD_TEST_CONFIG)`). */
export interface K6RunConfig {
	readonly baseUrl: string;
	readonly apiPrefix: string;
	readonly origins: LoadTestJob["origins"];
	readonly trafficKey: string;
	readonly tenantSlug: string;
	readonly virtualUsers: number;
	readonly stages: readonly LoadTestStage[];
	/** `ENDPOINT` runs call this one path; otherwise the scenarios below run, by weight. */
	readonly endpoint: string | null;
	readonly scenarios: readonly { readonly scenario: LoadTestScenario; readonly weight: number }[];
	readonly customers: LoadTestJob["customers"];
	readonly staff: LoadTestJob["staff"];
}

/**
 * The scenarios a run picks from, with their weights (one scenario: weight 1; a mix: its weights, zeros left out;
 * an `ENDPOINT` run: none).
 *
 * **How to use:** `scenarioWeights(job)` → `[{ scenario: "BROWSE", weight: 3 }, …]`.
 * **Where to use:** building the k6 plan ({@link k6RunConfig}); anything that must show a run's scenario mix.
 * **Design:** pure function (SRP); a mix's defaults come from the shared `LOAD_TEST_SCENARIOS` catalogue, so a new
 * scenario needs no change here (OCP).
 */
export function scenarioWeights(job: Pick<LoadTestJob, "target" | "scenario" | "mixWeights">): { scenario: LoadTestScenario; weight: number }[] {
	if (job.target === "SCENARIO" && job.scenario !== null) {
		return [{ scenario: job.scenario, weight: 1 }];
	}
	if (job.target === "MIX") {
		return LoadTestScenarioSchema.options.flatMap((scenario) => {
			const weight: number = job.mixWeights?.[scenario] ?? LOAD_TEST_SCENARIOS[scenario].defaultWeight;
			return weight > 0 ? [{ scenario, weight }] : [];
		});
	}
	return [];
}

/**
 * One run's plan for the k6 script: the job's target (or `targetOverride`, without a trailing slash), its traffic
 * shape as k6 stages, the scenario weights and the load-test users.
 *
 * **How to use:** `JSON.stringify(k6RunConfig(job, env.LOAD_TEST_TARGET_URL))`, written where the script reads it.
 * **Where to use:** `runLoadTest` only.
 * **Design:** pure mapping (SRP, no I/O) from the queue's contract to the script's input; the stage maths stays in
 * `@workspace/shared` (`loadTestStages`, DRY with the API's preview).
 */
export function k6RunConfig(job: LoadTestJob, targetOverride: string | undefined): K6RunConfig {
	return {
		baseUrl: (targetOverride ?? job.baseUrl).replace(/\/$/, ""),
		apiPrefix: job.apiPrefix,
		origins: job.origins,
		trafficKey: job.trafficKey,
		tenantSlug: job.tenantSlug,
		virtualUsers: job.virtualUsers,
		stages: loadTestStages(job.shape, job.requestsPerSecond, job.durationSeconds),
		endpoint: job.target === "ENDPOINT" ? job.endpoint : null,
		scenarios: scenarioWeights(job),
		customers: job.customers,
		staff: job.staff,
	};
}
