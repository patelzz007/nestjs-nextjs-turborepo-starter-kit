import { HttpStatus } from "@nestjs/common";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { HealthResponseSchema, PingResponseSchema, type DeepHealthResponse, type HealthResponse, type ReadinessResponse } from "@workspace/shared";
import { afterEach, describe, expect, it, vi } from "vitest";

import { HealthService } from "@kit/health";

import { PrismaService } from "../../../../../prisma/prisma.service";
import { HealthController } from "../health.controller";
import { prismaDatabaseProbe } from "../health.module";
import { createTestTypedConfig } from "../../../../../../e2e/support/test-api-env";

/**
 * Serves `GET /<path>` through a real Nest + Fastify app routing to the given
 * controller, and validates the body against the shared contract. Used for the
 * deprecated `GET /health` alias: the route stays supported for uptime
 * monitors, so it is exercised as a route rather than as a method call.
 */
async function getThroughRouter(service: HealthService, path: string): Promise<HealthResponse> {
	const moduleRef = await Test.createTestingModule({ controllers: [HealthController], providers: [{ provide: HealthService, useValue: service }] }).compile();
	const app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
	try {
		await app.init();
		await app.getHttpAdapter().getInstance().ready();
		const response = await app.inject({ method: "GET", url: `/${path}` });
		expect(response.statusCode).toBe(HttpStatus.OK);
		return HealthResponseSchema.parse(response.json());
	} finally {
		await app.close();
	}
}

/**
 * The metadata key `@SkipThrottle({ name: true })` writes, per throttler (`THROTTLER:SKIP<name>`). `@nestjs/throttler`
 * defines it as `THROTTLER_SKIP` but does not export it from its entry point.
 */
const THROTTLER_SKIP_KEY = "THROTTLER:SKIP";

/** The decorated `getPing` handler (read off its property descriptor). */
function pingHandler(): HealthController["getPing"] {
	const descriptor: TypedPropertyDescriptor<HealthController["getPing"]> | undefined = Object.getOwnPropertyDescriptor(HealthController.prototype, "getPing");
	const handler: HealthController["getPing"] | undefined = descriptor?.value;
	if (handler === undefined) {
		throw new Error("HealthController.getPing is not a method");
	}
	return handler;
}

function pingSkipsThrottler(name: string): boolean {
	return Reflect.getMetadata(`${THROTTLER_SKIP_KEY}${name}`, pingHandler()) === true;
}

describe("HealthController", () => {
	const service = new HealthService(prismaDatabaseProbe(new PrismaService(createTestTypedConfig())), []);
	const controller = new HealthController(service);

	afterEach(() => {
		vi.restoreAllMocks();
	});

	it("returns the welcome message", () => {
		expect(controller.getHello()).toBe("Hello from the API!");
	});

	it("delegates GET /health/live to the liveness probe", () => {
		const liveness = vi.spyOn(service, "liveness");

		expect(controller.getLiveness().status).toBe("ok");
		expect(liveness).toHaveBeenCalledTimes(1);
	});

	it("delegates GET /health/ready to the readiness probe", async () => {
		const ready: ReadinessResponse = { status: "ready", checks: [], timestamp: service.liveness().timestamp };
		vi.spyOn(service, "readiness").mockResolvedValue(ready);

		await expect(controller.getReadiness()).resolves.toBe(ready);
	});

	it("delegates the legacy GET /health probe", async () => {
		const health = vi.spyOn(service, "healthCheck").mockResolvedValue({ status: "ok", db: "connected", timestamp: service.liveness().timestamp });

		await expect(getThroughRouter(service, "health")).resolves.toMatchObject({ status: "ok", db: "connected" });
		expect(health).toHaveBeenCalledTimes(1);
	});

	it("delegates GET /health/deep to the deep probe", async () => {
		const deep = { status: "ok", db: "connected", timestamp: service.liveness().timestamp, filesystem: "ok", checks: {}, modules: [] } satisfies DeepHealthResponse;
		vi.spyOn(service, "deepHealthCheck").mockResolvedValue(deep);

		await expect(controller.getDeepHealth()).resolves.toBe(deep);
	});

	it("answers GET /health/ping with a timestamp the apps can time, never cached", async () => {
		const moduleRef = await Test.createTestingModule({ controllers: [HealthController], providers: [{ provide: HealthService, useValue: service }] }).compile();
		const app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
		try {
			await app.init();
			await app.getHttpAdapter().getInstance().ready();
			const response = await app.inject({ method: "GET", url: "/health/ping" });
			expect(response.statusCode).toBe(HttpStatus.OK);
			expect(response.headers["cache-control"]).toBe("no-store");
			expect(PingResponseSchema.parse(response.json()).timestamp).toBeGreaterThan(0);
		} finally {
			await app.close();
		}
	});

	it("leaves GET /health/ping out of the per-route and per-principal limits, so open tabs behind one IP never trip them", () => {
		expect(pingSkipsThrottler("strict")).toBe(true);
		expect(pingSkipsThrottler("default")).toBe(true);
		// The per-IP flood limit still counts it.
		expect(pingSkipsThrottler("preAuth")).toBe(false);
	});
});
