import { HttpStatus } from "@nestjs/common";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DependencyUnavailableError } from "@kit/core";

import { DeepHealthResponseSchema } from "../contracts/health.contracts";
import { HealthService } from "../health.service";
import { toModuleHealthDetails, type ModuleHealthIndicator, type RegisteredModuleHealthIndicator } from "../module-health";
import { HEALTH_PROBE_TIMEOUT_MS } from "../probe-with-timeout";

/** How the scripted database answers its ping. */
type DatabaseMode = "up" | "down" | "hangs";

/** The database probe a product would build over its ORM; scripted, and counting its pings. */
class ScriptedDatabase {
	public mode: DatabaseMode = "up";

	public pings = 0;

	public readonly probe: ModuleHealthIndicator = {
		isHealthy: (): Promise<boolean> => {
			this.pings += 1;
			if (this.mode === "down") {
				return Promise.reject(new Error("ECONNREFUSED"));
			}
			if (this.mode === "hangs") {
				return new Promise<boolean>(() => undefined);
			}
			return Promise.resolve(true);
		},
	};
}

function indicator(healthy: boolean | "throws" | "hangs"): ModuleHealthIndicator {
	return {
		isHealthy: async (): Promise<boolean> => {
			if (healthy === "throws") throw new Error("broker down");
			if (healthy === "hangs") return new Promise<boolean>(() => undefined);
			return healthy;
		},
	};
}

/** Run readiness and return the typed failure, or fail the test if it succeeded. */
async function readinessFailure(service: HealthService): Promise<DependencyUnavailableError> {
	try {
		await service.readiness();
	} catch (error) {
		if (error instanceof DependencyUnavailableError) {
			return error;
		}
		throw error;
	}
	throw new Error("readiness() unexpectedly succeeded");
}

describe("HealthService", () => {
	let database: ScriptedDatabase;

	function createService(indicators: readonly RegisteredModuleHealthIndicator[] = []): HealthService {
		return new HealthService(database.probe, indicators);
	}

	beforeEach(() => {
		database = new ScriptedDatabase();
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	describe("liveness", () => {
		it("reports ok without touching the database, even before startup finished", () => {
			const result = createService().liveness();

			expect(result.status).toBe("ok");
			expect(result.uptimeSeconds).toBeGreaterThanOrEqual(0);
			expect(database.pings).toBe(0);
		});

		it("stays ok while the instance is draining", () => {
			const service = createService();
			service.markReady();
			service.markNotReady();

			expect(service.liveness().status).toBe("ok");
		});
	});

	describe("ping", () => {
		it("answers only a timestamp, without touching the database", () => {
			expect(createService().ping().timestamp).toBeGreaterThan(0);
			expect(database.pings).toBe(0);
		});
	});

	describe("readiness", () => {
		it("is ready when started and the database answers", async () => {
			const service = createService();
			service.markReady();

			const result = await service.readiness();

			expect(result.status).toBe("ready");
			expect(result.checks).toEqual([
				{ name: "startup", status: "up", critical: true },
				{ name: "database", status: "up", critical: true },
			]);
		});

		it("is not ready (503) before markReady()", async () => {
			const failure = await readinessFailure(createService());

			expect(failure.httpStatus).toBe(HttpStatus.SERVICE_UNAVAILABLE);
			expect(failure.details?.checks).toContainEqual({ name: "startup", status: "down", critical: true });
		});

		it("is not ready after markNotReady() (graceful shutdown)", async () => {
			const service = createService();
			service.markReady();
			service.markNotReady();

			await expect(service.readiness()).rejects.toBeInstanceOf(DependencyUnavailableError);
		});

		it("is not ready when the database ping fails", async () => {
			database.mode = "down";
			const service = createService();
			service.markReady();

			const failure = await readinessFailure(service);

			expect(failure.details?.checks).toContainEqual({ name: "database", status: "down", critical: true });
		});

		it("is not ready when the database hangs past the probe timeout", async () => {
			vi.useFakeTimers();
			database.mode = "hangs";
			const service = createService();
			service.markReady();

			const pending = readinessFailure(service);
			await vi.advanceTimersByTimeAsync(HEALTH_PROBE_TIMEOUT_MS);
			const failure = await pending;

			expect(failure.details?.checks).toContainEqual({ name: "database", status: "down", critical: true });
		});

		it("fails on a critical module indicator", async () => {
			const service = createService([{ name: "payments", indicator: indicator(false), critical: true }]);
			service.markReady();

			const failure = await readinessFailure(service);

			expect(failure.details?.checks).toContainEqual({ name: "payments", status: "down", critical: true });
		});

		it("reports but ignores failing non-critical indicators (no shared-broker outage)", async () => {
			const service = createService([
				{ name: "kafka", indicator: indicator("throws"), critical: false },
				{ name: "queue", indicator: indicator(true), critical: false },
			]);
			service.markReady();

			const result = await service.readiness();

			expect(result.status).toBe("ready");
			expect(result.checks).toContainEqual({ name: "kafka", status: "down", critical: false });
			expect(result.checks).toContainEqual({ name: "queue", status: "up", critical: false });
		});

		it("carries a down indicator's report (Kafka state / lastFailure) on its readiness check", async () => {
			let connected = false;
			const kafka: ModuleHealthIndicator = {
				isHealthy: async (): Promise<boolean> => Promise.resolve(connected),
				getReport: async () =>
					Promise.resolve(connected ? { state: "connected" } : { state: "connecting", lastFailure: "producer connecting: Local: Broker transport failure" }),
			};
			const service = createService([{ name: "kafka", indicator: kafka, critical: false }]);
			service.markReady();

			expect((await service.readiness()).checks).toContainEqual({
				name: "kafka",
				status: "down",
				critical: false,
				details: { state: "connecting", lastFailure: "producer connecting: Local: Broker transport failure" },
			});

			connected = true;

			expect((await service.readiness()).checks).toContainEqual({ name: "kafka", status: "up", critical: false, details: { state: "connected" } });
		});

		it("times out a hanging indicator instead of hanging the probe", async () => {
			vi.useFakeTimers();
			const service = createService([{ name: "rabbitmq", indicator: indicator("hangs"), critical: true }]);
			service.markReady();

			const pending = readinessFailure(service);
			await vi.advanceTimersByTimeAsync(HEALTH_PROBE_TIMEOUT_MS);

			expect((await pending).details?.checks).toContainEqual({ name: "rabbitmq", status: "down", critical: true });
		});
	});

	describe("legacy /health", () => {
		it("throws 503 while starting up", async () => {
			await expect(createService().healthCheck()).rejects.toBeInstanceOf(DependencyUnavailableError);
		});

		it("reports the database status once ready", async () => {
			const service = createService();
			service.markReady();

			await expect(service.healthCheck()).resolves.toMatchObject({ status: "ok", db: "connected" });
			database.mode = "down";
			await expect(service.healthCheck()).resolves.toMatchObject({ status: "ok", db: "disconnected" });
		});
	});

	describe("deep health", () => {
		it("includes module reports", async () => {
			const service = createService([
				{
					name: "queue",
					indicator: { isHealthy: (): Promise<boolean> => Promise.resolve(true), getReport: (): Promise<{ waiting: number }> => Promise.resolve({ waiting: 0 }) },
					critical: false,
				},
				{ name: "kafka", indicator: indicator("throws"), critical: false },
			]);
			service.markReady();

			const result = await service.deepHealthCheck();

			expect(result.modules).toEqual([
				{ name: "queue", healthy: true, details: { waiting: 0 } },
				{ name: "kafka", healthy: false, details: { error: "Health check failed" } },
			]);
		});

		it("throws 503 while starting up", async () => {
			await expect(createService().deepHealthCheck()).rejects.toBeInstanceOf(DependencyUnavailableError);
		});

		it("reports a disconnected database, and a module without a report as healthy with no details", async () => {
			const service = createService([{ name: "cache", indicator: indicator(true), critical: false }]);
			service.markReady();
			database.mode = "down";

			await expect(service.deepHealthCheck()).resolves.toMatchObject({ db: "disconnected", modules: [{ name: "cache", healthy: true, details: {} }] });
		});
	});

	describe("readiness reports", () => {
		it("shows an indicator whose report fails as such, without failing the probe", async () => {
			const flaky: ModuleHealthIndicator = { isHealthy: () => Promise.resolve(true), getReport: () => Promise.reject(new Error("stats down")) };
			const service = createService([{ name: "queue", indicator: flaky, critical: false }]);
			service.markReady();

			expect((await service.readiness()).checks).toContainEqual({ name: "queue", status: "up", critical: false, details: { error: "Health report failed" } });
		});

		it("carries a failing critical indicator's report into the 503 it answers", async () => {
			const authorization: ModuleHealthIndicator = { isHealthy: () => Promise.resolve(false), getReport: () => Promise.resolve({ systemRoles: 0 }) };
			const service = createService([{ name: "authorization", indicator: authorization, critical: true }]);
			service.markReady();

			expect((await readinessFailure(service)).details?.checks).toContainEqual({ name: "authorization", status: "down", critical: true, details: { systemRoles: 0 } });
		});
	});
});

describe("toModuleHealthDetails", () => {
	/** An epoch-ms `bigint` column, as a module report might carry it. */
	const LAST_EMAIL_AT_MS = 1_786_300_000_000;

	it("sends a bigint as a number and keeps every other scalar as-is", () => {
		expect(toModuleHealthDetails({ lastEmail: BigInt(LAST_EMAIL_AT_MS), backend: "bullmq", healthy: true, failed: 0, cursor: null })).toEqual({
			lastEmail: LAST_EMAIL_AT_MS,
			backend: "bullmq",
			healthy: true,
			failed: 0,
			cursor: null,
		});
	});

	it("produces details the deep-health response contract accepts", () => {
		const details = toModuleHealthDetails({ lastEmail: BigInt(LAST_EMAIL_AT_MS) });
		const parsed = DeepHealthResponseSchema.safeParse({
			status: "ok",
			db: "connected",
			timestamp: LAST_EMAIL_AT_MS,
			filesystem: "ok",
			checks: {},
			modules: [{ name: "notifications", healthy: true, details }],
		});
		expect(parsed.success).toBe(true);
	});
});
