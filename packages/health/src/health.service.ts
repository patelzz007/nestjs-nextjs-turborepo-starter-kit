// ============================================
// health.service.ts - liveness, readiness and diagnostics for a NestJS service
// ============================================
// Liveness never touches a dependency; readiness probes the database and every registered indicator (each bounded by
// `HEALTH_PROBE_TIMEOUT_MS`) and answers 503 (`DependencyUnavailableError`) when startup has not finished, shutdown
// began, or a CRITICAL probe fails. The product supplies the database probe and the indicators through two tokens.
//
// Design: Facade over the probes (one service answers every health route); DIP — it depends on the
// `ModuleHealthIndicator` port, never on Prisma or a broker; SRP — routing, auth and throttling stay in the
// product's controller.

import { Inject, Injectable } from "@nestjs/common";

import { DependencyUnavailableError } from "@kit/core";
import { nowEpochMs, type JsonObjectNode } from "@kit/core/contracts";

import {
	HealthResponseSchema,
	LivenessResponseSchema,
	PingResponseSchema,
	ReadinessResponseSchema,
	type DeepHealthResponse,
	type HealthResponse,
	type LivenessResponse,
	type ModuleHealth,
	type ModuleHealthDetailValue,
	type PingResponse,
	type ReadinessCheck,
	type ReadinessResponse,
} from "./contracts/health.contracts";
import { toModuleHealthDetails, type ModuleHealthIndicator, type RegisteredModuleHealthIndicator } from "./module-health";
import { HEALTH_PROBE_TIMEOUT_MS, probeWithTimeout } from "./probe-with-timeout";

/** Injection token: the `ModuleHealthIndicator` that pings the database. */
export const HEALTH_DATABASE_PROBE = "HEALTH_DATABASE_PROBE";

/** Injection token: the product's `readonly RegisteredModuleHealthIndicator[]`. */
export const MODULE_HEALTH_INDICATORS = "MODULE_HEALTH_INDICATORS";

/** Readiness probe names that are not module indicators. */
const STARTUP_PROBE = "startup";
const DATABASE_PROBE = "database";

/** The database status the legacy and deep answers report. */
const DATABASE_CONNECTED = "connected";
const DATABASE_DISCONNECTED = "disconnected";

/**
 * A readiness check as error-envelope JSON (an absent `details` is omitted, never `undefined`).
 *
 * **Design:** Mapper (pure).
 */
function toJsonReadinessCheck(check: ReadinessCheck): JsonObjectNode {
	const base = { name: check.name, status: check.status, critical: check.critical };
	return check.details === undefined ? base : { ...base, details: check.details };
}

/**
 * Answers every health probe of the service.
 *
 * **How to use:** provided by `HealthProbesModule.forRoot(…)`; the product's controller calls `liveness()`,
 * `ping()`, `readiness()`, `healthCheck()` and `deepHealthCheck()`; bootstrap calls `markReady()` once the app is
 * listening and the shutdown path calls `markNotReady()` first.
 * **Where to use:** the health controller, the bootstrap and graceful shutdown.
 * **Design:** Facade (one service, five answers); DIP (ports in, contracts out); State (the ready flag flips readiness).
 */
@Injectable()
export class HealthService {
	/** Set once the service has fully started; cleared when shutdown begins. */
	private _ready = false;

	private readonly _database: ModuleHealthIndicator;

	private readonly _indicators: readonly RegisteredModuleHealthIndicator[];

	/**
	 * Binds the database probe and the registered indicators.
	 *
	 * **How to use:** Nest injects both tokens; tests pass their own probes.
	 * **Where to use:** `HealthProbesModule` and tests.
	 * **Design:** Constructor injection (DIP).
	 */
	public constructor(
		@Inject(HEALTH_DATABASE_PROBE) database: ModuleHealthIndicator,
		@Inject(MODULE_HEALTH_INDICATORS) indicators: readonly RegisteredModuleHealthIndicator[],
	) {
		this._database = database;
		this._indicators = indicators;
	}

	/**
	 * Marks the service as ready to serve.
	 *
	 * **How to use:** call once startup finished (database connected, routes registered).
	 * **Where to use:** the bootstrap.
	 * **Design:** State transition (not ready → ready).
	 */
	public markReady(): void {
		this._ready = true;
	}

	/**
	 * Marks the service as shutting down so readiness fails fast during graceful exit.
	 *
	 * **How to use:** call first in the shutdown sequence, before draining.
	 * **Where to use:** graceful shutdown.
	 * **Design:** State transition (ready → not ready).
	 */
	public markNotReady(): void {
		this._ready = false;
	}

	/**
	 * Liveness: the process is up and its event loop answers. Never touches a dependency or the ready flag — a restart
	 * would not fix a database outage, and killing a draining instance mid-shutdown loses requests.
	 *
	 * **How to use:** the `GET /health/live` handler returns it.
	 * **Where to use:** the liveness route only.
	 * **Design:** Query (no side effects).
	 */
	public liveness(): LivenessResponse {
		return LivenessResponseSchema.parse({ status: "ok", uptimeSeconds: process.uptime(), timestamp: nowEpochMs() });
	}

	/**
	 * The connection-quality probe's answer: the smallest the envelope allows, so clients time the round trip, not a
	 * payload.
	 *
	 * **How to use:** the `GET /health/ping` handler returns it.
	 * **Where to use:** the ping route only.
	 * **Design:** Query (no side effects).
	 */
	public ping(): PingResponse {
		return PingResponseSchema.parse({ timestamp: nowEpochMs() });
	}

	/**
	 * Readiness: can this instance serve traffic right now? Throws `DependencyUnavailableError` (503, the per-probe
	 * `checks` in `details`) when startup has not finished or shutdown began, the database does not answer within
	 * {@link HEALTH_PROBE_TIMEOUT_MS}, or a CRITICAL indicator fails. Non-critical indicators are reported but never
	 * flip readiness.
	 *
	 * **How to use:** the `GET /health/ready` handler returns it.
	 * **Where to use:** the readiness route (the load balancer's probe).
	 * **Design:** Composite evaluation — every probe runs in parallel, each bounded by the timeout decorator.
	 */
	public async readiness(): Promise<ReadinessResponse> {
		const [databaseUp, moduleResults] = await Promise.all([
			probeWithTimeout(() => this._database.isHealthy(), HEALTH_PROBE_TIMEOUT_MS),
			Promise.all(this._indicators.map(async (registered: RegisteredModuleHealthIndicator): Promise<ReadinessCheck> => this.readinessCheck(registered))),
		]);

		const checks: ReadinessCheck[] = [
			{ name: STARTUP_PROBE, status: this._ready ? "up" : "down", critical: true },
			{ name: DATABASE_PROBE, status: databaseUp ? "up" : "down", critical: true },
			...moduleResults,
		];

		const isReady: boolean = checks.every((check: ReadinessCheck): boolean => !check.critical || check.status === "up");
		if (!isReady) {
			throw new DependencyUnavailableError({
				message: "The API is not ready to serve traffic.",
				details: { status: "not_ready", checks: checks.map(toJsonReadinessCheck) },
			});
		}

		return ReadinessResponseSchema.parse({ status: "ready", checks, timestamp: nowEpochMs() });
	}

	/**
	 * Legacy `GET /health` answer — kept for existing uptime monitors (prefer liveness and readiness). Answers 200 with
	 * `db: "disconnected"` when the database is down; 503 only while starting or draining.
	 *
	 * **How to use:** the legacy `GET /health` handler returns it.
	 * **Where to use:** the deprecated alias route only.
	 * **Design:** Query.
	 */
	public async healthCheck(): Promise<HealthResponse> {
		this.assertStarted();
		return HealthResponseSchema.parse({ status: "ok", db: await this.databaseStatus(), timestamp: nowEpochMs() });
	}

	/**
	 * Diagnostics for humans: the database status and every indicator's health and report (a throwing indicator is
	 * shown as unhealthy). 503 only while starting or draining.
	 *
	 * **How to use:** the `GET /health/deep` handler returns it.
	 * **Where to use:** the deep diagnostics route only.
	 * **Design:** Query; indicators run one after another so the report is easy to read in order.
	 */
	public async deepHealthCheck(): Promise<DeepHealthResponse> {
		this.assertStarted();
		const db: string = await this.databaseStatus();

		const modules: ModuleHealth[] = [];
		for (const { name, indicator } of this._indicators) {
			try {
				const healthy: boolean = await indicator.isHealthy();
				const report = indicator.getReport === undefined ? {} : await indicator.getReport();
				modules.push({ name, healthy, details: toModuleHealthDetails(report) });
			} catch {
				modules.push({ name, healthy: false, details: { error: "Health check failed" } });
			}
		}

		return { status: "ok", db, timestamp: nowEpochMs(), filesystem: "ok", checks: {}, modules } satisfies DeepHealthResponse;
	}

	/**
	 * Throws 503 until `markReady()` (and again after `markNotReady()`).
	 *
	 * **Design:** Guard clause shared by the legacy and deep answers.
	 */
	private assertStarted(): void {
		if (!this._ready) {
			throw new DependencyUnavailableError({ message: "API is starting up" });
		}
	}

	/**
	 * `connected` / `disconnected`, from the database probe bounded by the timeout.
	 *
	 * **Design:** Query helper.
	 */
	private async databaseStatus(): Promise<string> {
		return (await probeWithTimeout(() => this._database.isHealthy(), HEALTH_PROBE_TIMEOUT_MS)) ? DATABASE_CONNECTED : DATABASE_DISCONNECTED;
	}

	/**
	 * One indicator's readiness check: its bounded probe, then its report (read AFTER the probe, so e.g. a broker's
	 * `lastFailure` is current).
	 *
	 * **Design:** Mapper over one registered indicator.
	 */
	private async readinessCheck({ name, indicator, critical }: RegisteredModuleHealthIndicator): Promise<ReadinessCheck> {
		const healthy: boolean = await probeWithTimeout(() => indicator.isHealthy(), HEALTH_PROBE_TIMEOUT_MS);
		const details = await this.readinessDetails(indicator);
		return { name, status: healthy ? "up" : "down", critical, ...(details === null ? {} : { details }) };
	}

	/**
	 * The indicator's report; `null` when it has none. A failing report is shown as such, never breaks the probe.
	 *
	 * **Design:** Mapper with a failure fallback.
	 */
	private async readinessDetails(indicator: ModuleHealthIndicator): Promise<Record<string, ModuleHealthDetailValue> | null> {
		if (indicator.getReport === undefined) {
			return null;
		}
		try {
			return toModuleHealthDetails(await indicator.getReport());
		} catch {
			return { error: "Health report failed" };
		}
	}
}
