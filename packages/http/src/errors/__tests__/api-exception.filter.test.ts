import "reflect-metadata";
import { Controller, Get, HttpException, HttpStatus, Res } from "@nestjs/common";
import { HttpAdapterHost } from "@nestjs/core";
import { ExecutionContextHost } from "@nestjs/core/helpers/execution-context-host";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import type { FastifyReply, FastifyRequest } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";

import { NotFoundError, STANDARD_ERROR_MESSAGES } from "@kit/core";
import type { CaughtValue } from "@kit/core/contracts";

import { ApiExceptionFilter, type ApiFailureRecord, type FailedRequestLog } from "../api-exception.filter";
import { AppErrorClassifier, ExceptionMapper, HttpExceptionClassifier } from "../exception-mapper";

class FailingController {
	public appError(): void {
		throw new NotFoundError({ message: "No such reward" });
	}

	public bug(): void {
		throw new TypeError("x is undefined");
	}

	public limited(): void {
		throw new HttpException({ message: "Slow down", retryAfterSeconds: 30 }, HttpStatus.TOO_MANY_REQUESTS);
	}

	public streamed(reply: FastifyReply): void {
		reply.raw.writeHead(HttpStatus.OK, { "content-type": "text/event-stream" });
		reply.raw.end("data: partial\n\n");
		throw new TypeError("failed mid-stream");
	}
}

/** A value that is not an Error, as a handler might throw it (Nest hands the filter whatever was thrown). */
const NON_ERROR_THROWN: CaughtValue = "a string, not an Error";

// The unit runner has no decorator transform: apply them as the compiler would.
for (const [method, path] of [
	["appError", "app-error"],
	["bug", "bug"],
	["limited", "limited"],
	["streamed", "streamed"],
] satisfies [keyof FailingController, string][]) {
	const descriptor = Object.getOwnPropertyDescriptor(FailingController.prototype, method);
	if (descriptor === undefined) {
		throw new Error(`FailingController.${method} is not a method`);
	}
	Get(path)(FailingController.prototype, method, descriptor);
}
Res()(FailingController.prototype, "streamed", 0);
Controller("errors")(FailingController);

const EnvelopeSchema = z.object({
	success: z.literal(false),
	error: z.object({ code: z.string(), message: z.string(), details: z.record(z.string(), z.json()).optional() }),
	meta: z.object({ correlationId: z.string(), timestamp: z.number() }),
});

/** What the filter told its ports during one request. */
interface Recorded {
	readonly warnings: { readonly message: string; readonly log: FailedRequestLog }[];
	readonly errors: { readonly message: string; readonly log: FailedRequestLog }[];
	readonly failures: ApiFailureRecord[];
}

describe("ApiExceptionFilter", () => {
	let app: NestFastifyApplication;
	const recorded: Recorded = { warnings: [], errors: [], failures: [] };
	let userId: string | undefined;

	beforeAll(async () => {
		const moduleRef = await Test.createTestingModule({ controllers: [FailingController] }).compile();
		app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
		const filter = new ApiExceptionFilter(app.get(HttpAdapterHost), {
			mapper: new ExceptionMapper([new AppErrorClassifier(), new HttpExceptionClassifier()]),
			exposeInternalErrors: false,
			correlationIdOf: (request: FastifyRequest): string => `corr-${request.id}`,
			userIdOf: (): string | undefined => userId,
			describeError: (exception: CaughtValue): string => (exception instanceof Error ? exception.message : "non-error"),
			recordFailure: (_request: FastifyRequest, failure: ApiFailureRecord): Promise<void> => {
				recorded.failures.push(failure);
				return Promise.resolve();
			},
			warn: (message: string, log: FailedRequestLog): void => {
				recorded.warnings.push({ message, log });
			},
			error: (message: string, log: FailedRequestLog): void => {
				recorded.errors.push({ message, log });
			},
		});
		app.useGlobalFilters(filter);
		await app.init();
		const fastify = app.getHttpAdapter().getInstance();
		// Real request and reply objects, handed to the filter as Nest would for a thrown non-Error.
		fastify.get("/raw/non-error", async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
			await filter.catch(NON_ERROR_THROWN, new ExecutionContextHost([request, reply]));
		});
		await fastify.ready();
	});

	afterAll(async () => {
		await app.close();
	});

	beforeEach(() => {
		recorded.warnings.length = 0;
		recorded.errors.length = 0;
		recorded.failures.length = 0;
		userId = undefined;
	});

	it("answers an AppError with the envelope, logs it as a warning and audits it first", async () => {
		userId = "user-7";
		const response = await app.inject({ method: "GET", url: "/errors/app-error?token=secret" });
		const envelope = EnvelopeSchema.parse(response.json());

		expect(response.statusCode).toBe(404);
		expect(envelope.error).toEqual({ code: "NOT_FOUND", message: "No such reward" });
		expect(envelope.meta.correlationId).toMatch(/^corr-/u);
		expect(recorded.failures).toHaveLength(1);
		expect(recorded.failures.at(0)).toMatchObject({
			status: 404,
			errorCode: "NOT_FOUND",
			responseBody: { success: false, error: { code: "NOT_FOUND", message: "No such reward" } },
		});
		expect(recorded.failures.at(0)?.cause).toBeInstanceOf(NotFoundError);
		expect(recorded.warnings).toHaveLength(1);
		expect(recorded.warnings.at(0)?.message).toBe("HTTP GET /errors/app-error?token=[REDACTED] failed with 404 NOT_FOUND");
		expect(recorded.warnings.at(0)?.log).toMatchObject({ context: "GlobalExceptionFilter", userId: "user-7", metadata: { httpStatus: 404, errorName: "NotFoundError" } });
		expect(recorded.errors).toEqual([]);
	});

	it("answers a bug with the generic 500, logging it as an error with its stack", async () => {
		const response = await app.inject({ method: "GET", url: "/errors/bug" });

		expect(response.statusCode).toBe(500);
		expect(EnvelopeSchema.parse(response.json()).error).toEqual({ code: "INTERNAL_ERROR", message: STANDARD_ERROR_MESSAGES.INTERNAL_ERROR });
		expect(recorded.errors.at(0)?.log.trace).toContain("TypeError: x is undefined");
		expect(recorded.errors.at(0)?.log.userId).toBeUndefined();
	});

	it("sets Retry-After from details.retryAfterSeconds", async () => {
		const response = await app.inject({ method: "GET", url: "/errors/limited" });

		expect(response.statusCode).toBe(429);
		expect(response.headers["retry-after"]).toBe("30");
	});

	it("logs a thrown non-Error without a stack", async () => {
		const response = await app.inject({ method: "GET", url: "/raw/non-error" });

		expect(response.statusCode).toBe(500);
		expect(recorded.errors.at(0)?.log.metadata).toMatchObject({ errorName: "NonErrorThrown", errorMessage: "non-error" });
		expect(recorded.errors.at(0)?.log.trace).toBeUndefined();
	});

	it("only logs and audits a failure after a stream has started (the status line is gone)", async () => {
		const response = await app.inject({ method: "GET", url: "/errors/streamed" });

		expect(response.statusCode).toBe(200);
		expect(response.body).toBe("data: partial\n\n");
		expect(recorded.errors).toHaveLength(1);
		expect(recorded.failures).toHaveLength(1);
	});
});

describe("ApiExceptionFilter.buildEnvelope", () => {
	it("degrades a mapping the envelope refuses to a generic 500 body", () => {
		const envelope = ApiExceptionFilter.buildEnvelope({ httpStatus: 400, code: "not a code", message: "x", details: undefined }, "corr-1");
		expect(envelope.error).toEqual({ code: "INTERNAL_ERROR", message: STANDARD_ERROR_MESSAGES.INTERNAL_ERROR });
		expect(envelope.meta.correlationId).toBe("corr-1");
	});

	it("includes details when the mapping has them", () => {
		expect(ApiExceptionFilter.buildEnvelope({ httpStatus: 400, code: "BAD_REQUEST", message: "x", details: { field: "email" } }, "c").error.details).toEqual({
			field: "email",
		});
	});
});
