// ============================================
// module-health.ts - the port every health indicator implements, and its report's JSON-safe form
// ============================================
// A product registers one `ModuleHealthIndicator` per dependency it wants probed (a broker, a cache, reference data),
// says whether readiness depends on it (`critical`), and the health service aggregates them. The database is probed
// through the same port.
//
// Design: Port (DIP) — the health service depends on this interface, never on a concrete broker or ORM; ISP — an
// indicator implements one required method, the report is optional.

import { isBigIntPrimitive } from "@kit/core/contracts";

import type { ModuleHealthDetailValue } from "./contracts/health.contracts";

/** Scalar value a module health report may carry (a `bigint` is allowed and sent as a number). */
export type ModuleHealthReportValue = string | number | boolean | bigint | null;

/** Detailed per-module health report. */
export type ModuleHealthReport = Readonly<Record<string, ModuleHealthReportValue>>;

/** One dependency's health probe. */
export interface ModuleHealthIndicator {
	/** `true` when the dependency answers; a rejection counts as `false`. */
	readonly isHealthy: () => Promise<boolean>;
	/** Optional diagnostics, shown by `/health/deep` and on the readiness check. */
	readonly getReport?: () => Promise<ModuleHealthReport>;
}

/** One registered indicator plus whether readiness depends on it. */
export interface RegisteredModuleHealthIndicator {
	/** The check's name in the probe answers (`kafka`, `cache`, …). */
	readonly name: string;
	/** The probe. */
	readonly indicator: ModuleHealthIndicator;
	/**
	 * `true` → a failing probe makes `GET /health/ready` answer 503 and the load balancer stops routing to this
	 * instance. Only mark a dependency critical when the service genuinely cannot serve traffic without it — every
	 * instance fails the same probe at the same moment, so a non-essential dependency marked critical turns a blip into
	 * a full outage.
	 */
	readonly critical: boolean;
}

/**
 * Maps a module report to its JSON-safe contract shape (`ModuleHealthSchema.details`): a `bigint` (an epoch-ms
 * column, a counter) is sent as a number; every other scalar is kept as-is.
 *
 * **How to use:** `toModuleHealthDetails(await indicator.getReport())`.
 * **Where to use:** wherever a report is put into a probe answer (the health service does it for you).
 * **Design:** Pure function (Mapper) — no state, one responsibility (SRP).
 */
export function toModuleHealthDetails(report: ModuleHealthReport): Record<string, ModuleHealthDetailValue> {
	return Object.fromEntries(
		Object.entries(report).map(([key, value]: readonly [string, ModuleHealthReportValue]): readonly [string, ModuleHealthDetailValue] => [
			key,
			isBigIntPrimitive(value) ? Number(value) : value,
		]),
	);
}
