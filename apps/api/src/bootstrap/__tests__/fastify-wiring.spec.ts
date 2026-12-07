import "reflect-metadata";
import { Module } from "@nestjs/common";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { API_VERSION_OVERRIDE_HEADER, epochMs, type DeprecatedApiVersion } from "@workspace/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { createTestTypedConfig } from "../../../e2e/support/test-api-env";
import { RequestMetricsRecorder } from "../../contexts/operations/public-api";
import { RequestContextService } from "../../platform/infrastructure/context/request-context";
import { LOG_FIELDS_SOURCE, LogService } from "@kit/logging";
import { requestLogFieldsSource } from "../../platform/infrastructure/logging/logs.module";
import { HttpServerClosing } from "@kit/http";
import { apiVersionOfUrl } from "../fastify-api-version";
import { fastifyErrorStatus, registerFastifyHooks, sunsetHeaderFor } from "../register-fastify-hooks";
import { registerFastifyPlugins } from "../register-fastify-plugins";
import { registerHttpShutdown } from "../register-http-shutdown";

/** HTTP statuses the probe routes answer with. */
const OK = 200;
const BAD_REQUEST = 400;
const NOT_FOUND = 404;
const SERVER_ERROR = 500;
const HTML = "<html><head><style>p{}</style><script>1</script></head></html>";
/** 2027-01-01T00:00:00Z, a sample removal date of a deprecated version. */
const SUNSET_AT = epochMs(1_798_761_600_000);
const SUNSET_HEADER = "Fri, 01 Jan 2027 00:00:00 GMT";

class WiringModule {}
Module({
	providers: [
		RequestContextService,
		{ provide: LOG_FIELDS_SOURCE, useFactory: requestLogFieldsSource, inject: [RequestContextService] },
		LogService,
		RequestMetricsRecorder,
		HttpServerClosing,
	],
})(WiringModule);

/** How a probe app differs from the default (development, no hardening, no deprecated version). */
interface WiringOptions {
	readonly isDev?: boolean;
	readonly hardening?: boolean;
	readonly deprecations?: readonly DeprecatedApiVersion[];
	/** A `cspNonce` reply decoration of the wrong shape (helmet absent). */
	readonly malformedNonce?: boolean;
}

/** The `requestTimeout` the onRoute hook put on a route's config (Fastify's config type does not declare it). */
function requestTimeoutOf(config: object): number | undefined {
	return z.number().optional().parse(Reflect.get(config, "requestTimeout"));
}

/** Released by a test to let the `/slow` route answer. */
let releaseSlow: () => void = (): void => undefined;
/** Resolves once the `/slow` route is in its handler. */
let slowEntered: Promise<void> = Promise.resolve();

/** A Fastify app with the API's plugins, hooks and shutdown wiring, plus probe routes; nothing listens. */
async function wiredApp(options: WiringOptions = {}): Promise<NestFastifyApplication> {
	const moduleRef = await Test.createTestingModule({ imports: [WiringModule] }).compile();
	const app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter(), { logger: false });
	await registerFastifyPlugins(app, { isDev: options.isDev ?? true }, createTestTypedConfig({ SECURITY_HARDENING_ENABLED: options.hardening === true ? "true" : "false" }));
	registerFastifyHooks(app, options.deprecations);
	registerHttpShutdown(app);
	const server = app.getHttpAdapter().getInstance();
	if (options.malformedNonce === true) {
		server.addHook("onRequest", (_request, reply, done): void => {
			Reflect.set(reply, "cspNonce", "not-a-nonce-pair");
			done();
		});
	}
	let entered: () => void = (): void => undefined;
	slowEntered = new Promise<void>((resolve) => {
		entered = resolve;
	});
	server.get("/slow", async () => {
		entered();
		await new Promise<void>((resolve) => {
			releaseSlow = resolve;
		});
		return { done: true };
	});
	server.get("/api/v1/things", () => ({ id: BigInt(7), names: ["a"], skipped: undefined }));
	server.get("/api/v1/strange", () => ({ handler: (): number => 1 }));
	server.get("/api/v1/stream", (request) => ({ requestTimeout: requestTimeoutOf(request.routeOptions.config) }));
	server.get("/api/v1/events", { config: { kept: true } }, (request) => ({
		kept: request.routeOptions.config.kept,
		requestTimeout: requestTimeoutOf(request.routeOptions.config),
	}));
	server.get("/page", (_request, reply) => {
		void reply.type("text/html").send(HTML);
	});
	server.get("/bytes", (_request, reply) => {
		void reply.type("application/octet-stream").send(Buffer.from("raw"));
	});
	server.get("/health/live", () => ({ status: "ok" }));
	server.get("/boom", () => {
		throw new Error("handler failed");
	});
	server.get("/refused", () => {
		throw Object.assign(new Error("bad input"), { statusCode: BAD_REQUEST });
	});
	await app.init();
	return app;
}

describe("registerFastifyHooks", () => {
	let app: NestFastifyApplication | undefined;

	afterEach(async () => {
		await app?.close();
		app = undefined;
		vi.restoreAllMocks();
	});

	it("names the request and the served version, and turns BigInt into numbers before serialization", async () => {
		app = await wiredApp();
		const server = app.getHttpAdapter().getInstance();

		const response = await server.inject({ method: "GET", url: "/api/v1/things", headers: { [API_VERSION_OVERRIDE_HEADER]: "v1" } });

		expect(response.statusCode).toBe(OK);
		expect(response.headers["x-api-version"]).toBe("v1");
		expect(response.headers.sunset).toBeUndefined();
		expect(response.json()).toEqual({ id: 7, names: ["a"] });
		expect(app.get(RequestMetricsRecorder).takeMinute().count).toBe(1);
	});

	it("dates the removal of a deprecated version on its responses", async () => {
		app = await wiredApp({ deprecations: [{ version: "v1", sunsetAt: SUNSET_AT }] });

		expect((await app.getHttpAdapter().getInstance().inject({ method: "GET", url: "/api/v1/things" })).headers.sunset).toBe(SUNSET_HEADER);
	});

	it("hands a payload it cannot normalise to Fastify unchanged", async () => {
		app = await wiredApp();

		expect((await app.getHttpAdapter().getInstance().inject({ method: "GET", url: "/api/v1/strange" })).statusCode).toBe(OK);
	});

	it("lifts the request timeout of streaming routes, keeping their other route config", async () => {
		app = await wiredApp();
		const server = app.getHttpAdapter().getInstance();

		expect((await server.inject({ method: "GET", url: "/api/v1/stream" })).json()).toEqual({ requestTimeout: 0 });
		expect((await server.inject({ method: "GET", url: "/api/v1/events" })).json()).toEqual({ kept: true, requestTimeout: 0 });
	});

	it("serves HTML as is without a CSP or with a nonce it cannot read, and with nonces and inline styles allowed under a CSP", async () => {
		app = await wiredApp({ isDev: false });
		expect((await app.getHttpAdapter().getInstance().inject({ method: "GET", url: "/page" })).body).toBe(HTML);
		await app.close();

		app = await wiredApp({ malformedNonce: true });
		expect((await app.getHttpAdapter().getInstance().inject({ method: "GET", url: "/page" })).body).toBe(HTML);
		await app.close();

		app = await wiredApp({ isDev: false, hardening: true });
		const hardened = await app.getHttpAdapter().getInstance().inject({ method: "GET", url: "/page" });

		expect(hardened.body).toMatch(/<style nonce="[^"]+">/u);
		expect(hardened.body).toMatch(/<script nonce="[^"]+">/u);
		expect(hardened.headers["content-security-policy"]).toContain("style-src 'self' 'unsafe-inline'");
	});

	it("passes binary payloads through, and counts no probe route or unmatched route under a template", async () => {
		app = await wiredApp();
		const server = app.getHttpAdapter().getInstance();

		expect((await server.inject({ method: "GET", url: "/bytes" })).body).toBe("raw");
		expect((await server.inject({ method: "GET", url: "/health/live" })).statusCode).toBe(OK);
		expect((await server.inject({ method: "GET", url: "/nowhere" })).statusCode).toBe(NOT_FOUND);
		expect(app.get(RequestMetricsRecorder).takeMinute().count).toBe(2);
	});

	it("logs a server failure with its stack, and leaves a client error to the access line", async () => {
		app = await wiredApp();
		const error = vi.spyOn(app.get(LogService), "error").mockReturnValue(undefined);
		const server = app.getHttpAdapter().getInstance();

		expect((await server.inject({ method: "GET", url: "/refused" })).statusCode).toBe(BAD_REQUEST);
		expect(error).not.toHaveBeenCalled();
		expect((await server.inject({ method: "GET", url: "/boom" })).statusCode).toBe(SERVER_ERROR);
		expect(error).toHaveBeenCalledTimes(1);
	});
});

describe("registerHttpShutdown", () => {
	it("ends event streams when closing begins, and closes each connection once its answer is out", async () => {
		const app = await wiredApp();
		const server = app.getHttpAdapter().getInstance();
		const closing = app.get(HttpServerClosing);
		let closingBegan: () => void = (): void => undefined;
		const closingStarted = new Promise<void>((resolve) => {
			closingBegan = resolve;
		});
		const original = closing.begin.bind(closing);
		const began = vi.spyOn(closing, "begin").mockImplementation((): void => {
			original();
			closingBegan();
		});
		const idle = vi.spyOn(server.server, "closeIdleConnections");

		expect((await server.inject({ method: "GET", url: "/api/v1/things" })).headers.connection).not.toBe("close");
		expect(idle).not.toHaveBeenCalled();
		const inFlight = server.inject({ method: "GET", url: "/slow" });
		await slowEntered;
		const closed = app.close();
		await closingStarted;
		releaseSlow();
		const answered = await inFlight;
		await closed;

		expect(began).toHaveBeenCalledTimes(1);
		expect(answered.headers.connection).toBe("close");
		expect(idle).toHaveBeenCalled();
	});
});

describe("fastifyErrorStatus", () => {
	it("answers the error's own client or server status, else 500", () => {
		expect(fastifyErrorStatus({ statusCode: BAD_REQUEST })).toBe(BAD_REQUEST);
		expect(fastifyErrorStatus({ statusCode: OK })).toBe(SERVER_ERROR);
		expect(fastifyErrorStatus({})).toBe(SERVER_ERROR);
	});
});

describe("sunsetHeaderFor", () => {
	it("dates the removal of a deprecated version, and says nothing for a current one", () => {
		expect(sunsetHeaderFor("v1", [{ version: "v1", sunsetAt: SUNSET_AT }])).toBe(SUNSET_HEADER);
		expect(sunsetHeaderFor("v2", [{ version: "v1", sunsetAt: SUNSET_AT }])).toBeNull();
		expect(sunsetHeaderFor("v1")).toBeNull();
	});
});

describe("apiVersionOfUrl", () => {
	it("reads the version segment of a versioned URL only", () => {
		expect(apiVersionOfUrl("/api/v2/rewards")).toBe("v2");
		expect(apiVersionOfUrl("/health")).toBeUndefined();
	});
});
