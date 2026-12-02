import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { API_DEPRECATED_VERSIONS, API_VERSION_OVERRIDE_HEADER, ApiVersionSchema, StringValueSchema, sunsetHeaderValue, type DeprecatedApiVersion } from "@workspace/shared";
import { z } from "zod";

import { HTTP_CLIENT_ERROR_MIN_STATUS, HTTP_SERVER_ERROR_MIN_STATUS } from "../platform/application/errors/http-status";
import { redactUrl } from "../platform/infrastructure/nest-logging/redaction";
import { readFirstHeader, readReplyHeader } from "../platform/infrastructure/utils/http-headers";
import { parsePreSerializationValue, serializePreSerializationValue, type PreSerializationPayload } from "../platform/infrastructure/utils/serialize-pre-serialization-value";
import { LogService } from "../platform/infrastructure/logging/logs.service";
import { UNAUDITED_PROBE_ROUTES } from "../platform/infrastructure/http/probe-routes";
import { RequestMetricsRecorder } from "../contexts/operations/public-api";
import { apiVersionOfUrl } from "./fastify-api-version";

/** CSP nonce pair stamped by `@fastify/helmet` on HTML responses. */
const CspNonceSchema = z
	.object({
		style: z.string(),
		script: z.string(),
	})
	.strict();

type CspNonce = z.output<typeof CspNonceSchema>;

/** Per-route config tweaks applied in the onRoute hook. */
interface FastifyRouteOptions {
	readonly url: string;
	config?: Record<string, string | number | boolean>;
}

/**
 * The status Fastify answers a failed request with: the error's own 4xx/5xx status, else 500. The `onError`
 * hooks run BEFORE Fastify sets `reply.statusCode` (it still reads 200 there), so the hook must derive it.
 */
export function fastifyErrorStatus(error: { readonly statusCode?: number | undefined }): number {
	const status: number | undefined = error.statusCode;
	return status !== undefined && status >= HTTP_CLIENT_ERROR_MIN_STATUS ? status : HTTP_SERVER_ERROR_MIN_STATUS;
}

/** The `Sunset` header for a response served at `version` when that version is deprecated (ADR 094), else null. */
export function sunsetHeaderFor(version: string, deprecations: readonly DeprecatedApiVersion[] = API_DEPRECATED_VERSIONS): string | null {
	const deprecated = deprecations.find((entry) => entry.version === version);
	return deprecated === undefined ? null : sunsetHeaderValue(deprecated.sunsetAt);
}

function readCspNonce(reply: object): CspNonce | undefined {
	if (!("cspNonce" in reply)) {
		return undefined;
	}
	const parsed = CspNonceSchema.safeParse(Reflect.get(reply, "cspNonce"));
	return parsed.success ? parsed.data : undefined;
}

/**
 * Wires Fastify-native hooks for routing tweaks, tracing, access logs, and serialization. `deprecations`
 * are the versions answered with a `Sunset` header (ADR 094).
 */
export function registerFastifyHooks(app: NestFastifyApplication, deprecations: readonly DeprecatedApiVersion[] = API_DEPRECATED_VERSIONS): void {
	const server = app.getHttpAdapter().getInstance();

	server.addHook("onRoute", (routeOptions: FastifyRouteOptions): void => {
		const { url } = routeOptions;

		if (url.includes("/stream") || url.includes("/events")) {
			routeOptions.config = {
				...(routeOptions.config ?? {}),
				requestTimeout: 0,
			};
		}
	});

	server.addHook("onSend", (request, reply, payload, done): void => {
		// `request.id` IS the correlation id (genReqId → platform/infrastructure/context/correlation-id.ts).
		reply.header("x-request-id", request.id);
		const servedVersion: string | undefined = apiVersionOfUrl(request.url);
		if (servedVersion !== undefined) {
			reply.header("x-api-version", servedVersion);
			const sunset: string | null = sunsetHeaderFor(servedVersion, deprecations);
			if (sunset !== null) {
				reply.header("Sunset", sunset);
			}
		}
		const contentType: string | undefined = readReplyHeader(reply.getHeader("content-type"));
		const payloadText = StringValueSchema.safeParse(payload);
		if (!payloadText.success || !contentType?.includes("text/html")) {
			done(null, payload);
			return;
		}

		const csp: string | undefined = readReplyHeader(reply.getHeader("content-security-policy"));
		if (csp !== undefined) {
			reply.header("Content-Security-Policy", csp.replace(/style-src 'self' 'nonce-[^;']*'/, "style-src 'self' 'unsafe-inline'"));
		}

		const nonce = readCspNonce(reply);
		if (nonce === undefined) {
			done(null, payloadText.data);
			return;
		}

		done(null, payloadText.data.replace(/<style>/g, `<style nonce="${nonce.style}">`).replace(/<script>/g, `<script nonce="${nonce.script}">`));
	});

	server.addHook("onResponse", (request, reply, done): void => {
		// This instance's request metrics (the operations console, ADR 068): by route template, never
		// the raw URL, and without the health probes and the agent reports.
		const route: string = request.routeOptions.url ?? "unmatched";
		if (!UNAUDITED_PROBE_ROUTES.has(route)) {
			app.get(RequestMetricsRecorder).record(`${request.method} ${route}`, reply.statusCode, reply.elapsedTime);
		}
		const logService: LogService = app.get(LogService);
		const servedVersion: string | undefined = apiVersionOfUrl(request.url);
		// A call that left its app's pinned version names it in `Accept-version` (ADR 094): the line says so.
		const isOverride: boolean = ApiVersionSchema.safeParse(readFirstHeader(request.headers[API_VERSION_OVERRIDE_HEADER])).success;
		const version: string = servedVersion === undefined ? "" : `${servedVersion}${isOverride ? " (override)" : ""} `;
		logService.info(`HTTP ${request.method} ${version}${redactUrl(request.url)} ${String(reply.statusCode)} ${reply.elapsedTime.toFixed(1)}ms (${request.id})`);
		done();
	});

	server.addHook("onError", (request, _reply, error, done): void => {
		// Client errors (4xx: malformed JSON, oversized body, …) are already
		// recorded by the onResponse access line and answered with the error
		// envelope — only server failures deserve an error-level entry + stack.
		if (fastifyErrorStatus(error) < HTTP_SERVER_ERROR_MIN_STATUS) {
			done();
			return;
		}
		const logService: LogService = app.get(LogService);
		const safeUrl: string = redactUrl(request.url);
		logService.error(`HTTP ${request.method} ${safeUrl} failed: ${error.message} (${request.id})`, {
			trace: error.stack,
			metadata: { requestId: request.id, url: safeUrl, method: request.method },
		});
		done();
	});

	server.addHook("preSerialization", (_request, _reply, payload: PreSerializationPayload, done): void => {
		const parsed = parsePreSerializationValue(payload);
		if (parsed === null) {
			done(null, payload);
			return;
		}
		done(null, serializePreSerializationValue(parsed));
	});
}
