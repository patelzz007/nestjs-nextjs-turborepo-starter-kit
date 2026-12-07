import "reflect-metadata";
import { Module, type NestApplicationOptions } from "@nestjs/common";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { apiDocsPath, type AccessTokenPayload, type RefreshTokenPayload } from "@workspace/shared";
import { afterEach, describe, expect, it, vi } from "vitest";

import { RecordingPrisma } from "../../../e2e/support/recording-prisma";
import { createTestApiConfig, createTestTypedConfig } from "../../../e2e/support/test-api-env";
import type { ApiConfig } from "../../config/api-config.schema";
import { TypedConfigService } from "../../config/typed-config.service";
import { RequestMetricsRecorder } from "../../contexts/operations/public-api";
import { ACCESS_TOKEN_STATE, ACCESS_TOKEN_VERIFIER } from "../../platform/application/ports/access-token.port";
import { RequestContextService } from "../../platform/infrastructure/context/request-context";
import { LOG_FIELDS_SOURCE, LogService } from "@kit/logging";
import { requestLogFieldsSource } from "../../platform/infrastructure/logging/logs.module";
import { HEALTH_DATABASE_PROBE, HealthService, MODULE_HEALTH_INDICATORS } from "@kit/health";
import { prismaDatabaseProbe } from "../../platform/presentation/http/health/health.module";
import { HttpServerClosing } from "@kit/http";
import { PrismaService } from "../../prisma/prisma.service";
import { bootstrapApp } from "../bootstrap-app";

/** HTTP statuses the boot probes answer with. */
const OK = 200;
const FOUND = 302;
const UNAUTHORIZED = 401;
/** Let the operating system choose a free port for each boot. */
const ANY_FREE_PORT = 0;

/** A valid production build running on localhost (the fixture's APP_URL). */
const PRODUCTION = { NODE_ENV: "production", REDIS_URL: "redis://cache.internal:6379", LOGIN_VERIFICATION_MODE: "new-device", TENANT_KMS_PROVIDER: "local" };

class BootModule {}
Module({
	providers: [
		{ provide: TypedConfigService, useValue: createTestTypedConfig() },
		{ provide: PrismaService, useValue: new RecordingPrisma().client },
		RequestContextService,
		{ provide: LOG_FIELDS_SOURCE, useFactory: requestLogFieldsSource, inject: [RequestContextService] },
		LogService,
		RequestMetricsRecorder,
		HttpServerClosing,
		HealthService,
		{ provide: HEALTH_DATABASE_PROBE, useFactory: prismaDatabaseProbe, inject: [PrismaService] },
		{ provide: MODULE_HEALTH_INDICATORS, useValue: [] },
		{
			provide: ACCESS_TOKEN_VERIFIER,
			useValue: {
				verifyAccessToken: (): Promise<AccessTokenPayload> => Promise.reject(new Error("no token")),
				verifyRefreshToken: (): Promise<RefreshTokenPayload> => Promise.reject(new Error("no token")),
			},
		},
		{ provide: ACCESS_TOKEN_STATE, useValue: { assertTokenValid: (): Promise<void> => Promise.resolve(), invalidate: (): void => undefined } },
	],
})(BootModule);

/** `config` with the port the operating system picks. */
function onAnyPort(config: ApiConfig): ApiConfig {
	return { ...config, http: { ...config.http, port: ANY_FREE_PORT } };
}

describe("bootstrapApp", () => {
	let app: NestFastifyApplication | undefined;
	const shutdownSignals: readonly NodeJS.Signals[] = ["SIGINT", "SIGTERM"];
	const ownListeners = new Map(shutdownSignals.map((signal) => [signal, process.listeners(signal)]));

	afterEach(async () => {
		await app?.close();
		app = undefined;
		// The boot registers SIGINT/SIGTERM handlers for graceful shutdown; the test process keeps only its own.
		for (const signal of shutdownSignals) {
			const own = ownListeners.get(signal) ?? [];
			for (const listener of process.listeners(signal)) {
				if (!own.includes(listener)) {
					process.removeListener(signal, listener);
				}
			}
		}
		vi.restoreAllMocks();
	});

	it("boots, serves the favicon and the public docs, and reports ready", async () => {
		vi.spyOn(process.stdout, "write").mockReturnValue(true);
		const markedReady = vi.spyOn(HealthService.prototype, "markReady");
		let decorated = 0;
		const instanceDecorator: NonNullable<NestApplicationOptions["instrument"]>["instanceDecorator"] = (instance) => {
			decorated += 1;
			return instance;
		};

		app = await bootstrapApp(onAnyPort(createTestApiConfig()), { rootModule: BootModule, instrument: { instanceDecorator } });
		const server = app.getHttpAdapter().getInstance();

		expect(decorated).toBeGreaterThan(0);
		expect((await server.inject({ method: "GET", url: "/favicon.ico" })).headers["content-type"]).toContain("image/svg+xml");
		expect((await server.inject({ method: "GET", url: "/docs" })).statusCode).toBe(FOUND);
		expect((await server.inject({ method: "GET", url: `${apiDocsPath("v1")}/favicon-32x32.png` })).headers.location).toBe("/favicon.ico");
		expect((await server.inject({ method: "GET", url: `${apiDocsPath("v1")}-json` })).statusCode).toBe(OK);
		expect(markedReady).toHaveBeenCalledTimes(1);
	});

	it("gates the docs behind a SuperAdmin session in production", async () => {
		vi.spyOn(process.stdout, "write").mockReturnValue(true);

		app = await bootstrapApp(onAnyPort(createTestApiConfig({ ...PRODUCTION, SWAGGER_ENABLED: "1" })), { rootModule: BootModule, instrument: undefined });

		expect((await app.getHttpAdapter().getInstance().inject({ method: "GET", url: "/docs" })).statusCode).toBe(UNAUTHORIZED);
	});

	it("mounts no docs when they are turned off", async () => {
		const banner = vi.spyOn(process.stdout, "write").mockReturnValue(true);

		app = await bootstrapApp(onAnyPort(createTestApiConfig({ SWAGGER_ENABLED: "0" })), { rootModule: BootModule, instrument: undefined });

		expect(banner.mock.calls.flat().join("")).not.toContain("Swagger docs at");
	});
});
