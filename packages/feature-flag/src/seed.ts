import { PERCENTAGE_MAX } from "./contracts/rollout";
import type { EngineVariant } from "./engine/engine-model";

// Seed builders (packages plan R10): the product picks what happened; these fill every column the way the running
// code would have, so seeded rows look like real ones and seed coverage sees every column filled.

/** Results keep two decimals, as the results job writes them. */
const RESULT_DECIMALS = 2;
const RESULT_SCALE = 10 ** RESULT_DECIMALS;

/** Where an experiment stands, with the times that state has (and only those). */
export type ExperimentSeedLifecycle =
	| { readonly status: "DRAFT" }
	| { readonly status: "RUNNING"; readonly startedAt: number; readonly plannedEndAt: number | null }
	| { readonly status: "STOPPED"; readonly startedAt: number; readonly plannedEndAt: number | null; readonly stoppedAt: number; readonly conclusion: string };

/** One experiment as the product describes it for a seed. */
export interface ExperimentSeed {
	readonly id: string;
	readonly key: string;
	readonly configKey: string;
	readonly name: string;
	readonly hypothesis: string;
	readonly trafficPercentage: number;
	readonly variants: readonly EngineVariant[];
	readonly controlValueName: string;
	readonly primaryMetric: string;
	readonly guardrailMetrics: readonly string[];
	readonly salt: string;
	readonly reason: string;
	readonly lifecycle: ExperimentSeedLifecycle;
	/** Who created it and last changed it, and when. */
	readonly createdBy: string;
	readonly createdAt: number;
	readonly updatedBy: string;
	readonly updatedAt: number;
}

/** An `Experiment` row, every column filled (`null` where the state has none). */
export interface ExperimentSeedRow {
	readonly id: string;
	readonly key: string;
	readonly configKey: string;
	readonly name: string;
	readonly hypothesis: string;
	readonly status: ExperimentSeedLifecycle["status"];
	readonly trafficPercentage: number;
	readonly variants: { readonly valueName: string; readonly allocation: number }[];
	readonly controlValueName: string;
	readonly primaryMetric: string;
	readonly guardrailMetrics: string[];
	readonly salt: string;
	readonly plannedEndAt: bigint | null;
	readonly startedAt: bigint | null;
	readonly stoppedAt: bigint | null;
	readonly conclusion: string | null;
	readonly reason: string;
	readonly createdBy: string;
	readonly createdAt: bigint;
	readonly updatedBy: string;
	readonly updatedAt: bigint;
}

/**
 * A seed that describes an experiment the API would refuse.
 *
 * **How to use:** `instanceof InvalidExperimentSeedError` when a seed run reports its failure.
 * **Where to use:** thrown by {@link experimentSeedRow} only.
 * **Design:** Inheritance — an `Error` subclass with its own name, so a seed failure says which seed is wrong (SRP).
 */
export class InvalidExperimentSeedError extends Error {
	/**
	 * Names the experiment and what is wrong with it.
	 *
	 * **How to use:** thrown by {@link experimentSeedRow}; a seed run fails on it.
	 * **Where to use:** seed builders only.
	 * **Design:** a dedicated error class (SRP) so a seed failure says which seed is wrong.
	 */
	public constructor(key: string, problem: string) {
		super(`Experiment seed "${key}": ${problem}`);
		this.name = "InvalidExperimentSeedError";
	}
}

/**
 * The epoch-millisecond time as the `BigInt` column holds it, or null.
 *
 * **Design:** SRP — the one conversion every nullable time column uses.
 */
function timeOrNull(epochMs: number | null): bigint | null {
	return epochMs === null ? null : BigInt(epochMs);
}

/**
 * An experiment row whose lifecycle columns agree with its status (a draft has no start, a running one no stop, a
 * stopped one a stop and a conclusion), after the checks the API makes: the variants share all of the traffic and
 * the control is one of them.
 *
 * **How to use:** `experimentSeedRow({ id, key, …, lifecycle: { status: "RUNNING", startedAt, plannedEndAt } })`, then
 * upsert the row.
 * **Where to use:** the product's feature-flag seed.
 * **Design:** Builder function (SRP); the discriminated `lifecycle` makes an impossible state unrepresentable.
 */
export function experimentSeedRow(seed: ExperimentSeed): ExperimentSeedRow {
	const allocated = seed.variants.reduce((total, variant) => total + variant.allocation, 0);
	if (allocated !== PERCENTAGE_MAX) {
		throw new InvalidExperimentSeedError(seed.key, `the variants share ${String(allocated)}% of the traffic, not 100%`);
	}
	if (!seed.variants.some((variant) => variant.valueName === seed.controlValueName)) {
		throw new InvalidExperimentSeedError(seed.key, `the control "${seed.controlValueName}" is not one of its variants`);
	}
	const { lifecycle } = seed;
	const started = lifecycle.status === "DRAFT" ? null : lifecycle;
	const stopped = lifecycle.status === "STOPPED" ? lifecycle : null;
	return {
		id: seed.id,
		key: seed.key,
		configKey: seed.configKey,
		name: seed.name,
		hypothesis: seed.hypothesis,
		status: lifecycle.status,
		trafficPercentage: seed.trafficPercentage,
		variants: seed.variants.map((variant) => ({ valueName: variant.valueName, allocation: variant.allocation })),
		controlValueName: seed.controlValueName,
		primaryMetric: seed.primaryMetric,
		guardrailMetrics: [...seed.guardrailMetrics],
		salt: seed.salt,
		plannedEndAt: timeOrNull(started?.plannedEndAt ?? null),
		startedAt: timeOrNull(started?.startedAt ?? null),
		stoppedAt: timeOrNull(stopped?.stoppedAt ?? null),
		conclusion: stopped?.conclusion ?? null,
		reason: seed.reason,
		createdBy: seed.createdBy,
		createdAt: BigInt(seed.createdAt),
		updatedBy: seed.updatedBy,
		updatedAt: BigInt(seed.updatedAt),
	};
}

/** One variant's measured outcome, as the product picks it for a seed. */
export interface VariantOutcomeSeed {
	readonly id: string;
	readonly valueName: string;
	readonly subjects: number;
	readonly mean: number;
}

/** A treatment's outcome with its confidence interval for the difference from the control. */
export interface TreatmentOutcomeSeed extends VariantOutcomeSeed {
	readonly ciLow: number;
	readonly ciHigh: number;
}

/** One metric's results for one experiment, as the product picks them for a seed. */
export interface ExperimentResultsSeed {
	readonly experimentId: string;
	readonly metric: string;
	readonly computedAt: number;
	readonly control: VariantOutcomeSeed;
	readonly treatments: readonly TreatmentOutcomeSeed[];
}

/** An `ExperimentResult` row, every column filled. */
export interface ExperimentResultSeedRow {
	readonly id: string;
	readonly experimentId: string;
	readonly metric: string;
	readonly valueName: string;
	readonly subjects: number;
	readonly mean: number;
	readonly delta: number | null;
	readonly ciLow: number | null;
	readonly ciHigh: number | null;
	readonly significant: boolean;
	readonly computedAt: bigint;
}

/**
 * A value rounded to the results' two decimals.
 *
 * **Design:** SRP — the results job's rounding, in one place.
 */
function rounded(value: number): number {
	return Math.round(value * RESULT_SCALE) / RESULT_SCALE;
}

/**
 * One metric's result rows the way the results job writes them: the control row has no difference and is never
 * significant; each treatment's difference is its mean minus the control's, significant when its confidence interval
 * leaves out zero.
 *
 * **How to use:** `experimentResultSeedRows({ experimentId, metric, computedAt, control, treatments })`, then upsert
 * each row.
 * **Where to use:** the product's feature-flag seed.
 * **Design:** Builder function (SRP) — the derived columns (`delta`, `significant`) are computed, never typed in, so
 * a seed cannot contradict itself.
 */
export function experimentResultSeedRows(seed: ExperimentResultsSeed): readonly ExperimentResultSeedRow[] {
	const { experimentId, metric, control } = seed;
	const computedAt = BigInt(seed.computedAt);
	return [
		{
			id: control.id,
			experimentId,
			metric,
			valueName: control.valueName,
			subjects: control.subjects,
			mean: control.mean,
			delta: null,
			ciLow: null,
			ciHigh: null,
			significant: false,
			computedAt,
		},
		...seed.treatments.map((treatment): ExperimentResultSeedRow => ({
			id: treatment.id,
			experimentId,
			metric,
			valueName: treatment.valueName,
			subjects: treatment.subjects,
			mean: treatment.mean,
			delta: rounded(treatment.mean - control.mean),
			ciLow: treatment.ciLow,
			ciHigh: treatment.ciHigh,
			significant: treatment.ciLow > 0 || treatment.ciHigh < 0,
			computedAt,
		})),
	];
}
