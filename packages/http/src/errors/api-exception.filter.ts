import type { ArgumentsHost, ExceptionFilter } from "@nestjs/common";
import type { HttpAdapterHost } from "@nestjs/core";
import type { FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";

import { redactUrl } from "@kit/audit";
import { AppError, isServerErrorStatus, STANDARD_ERROR_MESSAGES } from "@kit/core";
import { ApiErrorCodes, ApiErrorResponseSchema, nowEpochMs, type ApiErrorResponse, type CaughtValue, type JsonValue } from "@kit/core/contracts";

import type { ExceptionMapper, MappedError } from "./exception-mapper";

/** `details.retryAfterSeconds` → `Retry-After` header (RFC 9110 §10.2.3). */
const RetryAfterDetailSchema = z.object({ retryAfterSeconds: z.number().int().positive() });

/** Log context for every line this filter writes. */
const LOG_CONTEXT = "GlobalExceptionFilter";

/** One failed request as the audit trail records it. */
export interface ApiFailureRecord {
	readonly status: number;
	readonly errorCode: string;
	readonly responseBody: JsonValue;
	/** What was thrown — the real reason behind `errorCode`. */
	readonly cause: CaughtValue;
}

/** The structured fields of a failed-request log line. */
export interface FailedRequestLog {
	readonly context: string;
	readonly userId?: string;
	readonly metadata: {
		readonly correlationId: string;
		readonly httpStatus: number;
		readonly errorCode: string;
		readonly errorName: string;
		readonly errorMessage: string;
	};
	/** The error's stack, when the failure was an `Error`. */
	readonly trace?: string;
}

/**
 * What the filter needs from the product: its mapper, its environment, its request context, audit trail and logger.
 *
 * **Design:** DIP — the filter depends on these abstractions, never on the product's services; ISP — only the
 * operations it calls.
 */
export interface ApiExceptionFilterPorts {
	/** The product's mapping of any thrown value (its domain errors and database client included). */
	readonly mapper: ExceptionMapper;
	/** Development only: echo an unexpected error's message in `details.debug`, and keep 5xx messages. */
	readonly exposeInternalErrors: boolean;
	/** The request's correlation id (the same one the success envelope carries). */
	correlationIdOf(request: FastifyRequest): string;
	/** The authenticated user's id for the log line, when there is one. */
	userIdOf(request: FastifyRequest): string | undefined;
	/** A caught value's message for the log line. */
	describeError(exception: CaughtValue): string;
	/** Writes the failed request to the audit trail; never rejects (it logs its own write failures). */
	recordFailure(request: FastifyRequest, failure: ApiFailureRecord): Promise<void>;
	warn(message: string, log: FailedRequestLog): void;
	error(message: string, log: FailedRequestLog): void;
}

/**
 * The ONE place a thrown value becomes an HTTP error response.
 *
 * Every failure — `AppError`, a product's domain errors, Nest `HttpException` (guards, pipes, the validation pipe),
 * database errors, Fastify framework errors that Nest routes through its error handler, and plain bugs — is
 * normalised by the product's {@link ExceptionMapper} into:
 *
 * ```json
 * { "success": false,
 *   "error": { "code": "VALIDATION_ERROR", "message": "…", "details": { … } },
 *   "meta": { "correlationId": "…", "timestamp": 1790812800000 } }
 * ```
 *
 * which mirrors the success envelope produced by the response interceptor. Every failure is logged once with the
 * correlation id and the stack; a failed request is written to the audit trail BEFORE the response is sent; a
 * `details.retryAfterSeconds` becomes a `Retry-After` header; a response that already started streaming is only
 * logged.
 *
 * **How to use:** a product subclasses it with `@Catch()` and its Nest-injected services, passing the ports to
 * `super(httpAdapterHost, ports)`, and registers the subclass as `APP_FILTER`.
 * **Where to use:** once per NestJS + Fastify application.
 * **Design:** Template + DIP — the flow is fixed here, every product-specific step is a port; SRP — mapping lives in
 * the mapper, auditing in the product's audit trail, this class only orchestrates.
 */
export class ApiExceptionFilter implements ExceptionFilter<CaughtValue> {
	/**
	 * Builds the filter over Nest's HTTP adapter and the product's ports.
	 *
	 * **How to use:** `super(httpAdapterHost, { mapper, exposeInternalErrors, … })` from the product's subclass.
	 * **Where to use:** the product's filter subclass (or a test).
	 * **Design:** DIP — everything product-specific is injected.
	 */
	public constructor(
		private readonly _httpAdapterHost: HttpAdapterHost,
		private readonly _ports: ApiExceptionFilterPorts,
	) {}

	/**
	 * Nest does not await a filter, but Fastify sends nothing until `reply` is called, so the audit row is durably
	 * written before the client sees the error. Never rejects: `recordFailure` logs its own write failures.
	 *
	 * **How to use:** called by Nest for every exception (the subclass carries `@Catch()`).
	 * **Where to use:** Nest's exception pipeline only.
	 * **Design:** Template method — the fixed sequence map → log → audit → reply.
	 */
	public async catch(exception: CaughtValue, host: ArgumentsHost): Promise<void> {
		const http = host.switchToHttp();
		const request: FastifyRequest = http.getRequest<FastifyRequest>();
		const reply: FastifyReply = http.getResponse<FastifyReply>();
		const mapped: MappedError = this._ports.mapper.map(exception, { exposeInternalErrors: this._ports.exposeInternalErrors });
		const correlationId: string = this._ports.correlationIdOf(request);

		this.logFailedRequest(exception, mapped, request, correlationId);

		const envelope: ApiErrorResponse = ApiExceptionFilter.buildEnvelope(mapped, correlationId);
		await this._ports.recordFailure(request, {
			status: mapped.httpStatus,
			errorCode: envelope.error.code,
			responseBody: ApiExceptionFilter.toJsonValue(envelope),
			cause: exception,
		});

		const { httpAdapter } = this._httpAdapterHost;
		if (httpAdapter.isHeadersSent(reply)) {
			// A streaming response (SSE) already started — the status line is gone, so the failure can only be logged.
			return;
		}

		const retryAfter = RetryAfterDetailSchema.safeParse(mapped.details);
		if (retryAfter.success) {
			httpAdapter.setHeader(reply, "Retry-After", String(retryAfter.data.retryAfterSeconds));
		}
		httpAdapter.reply(reply, envelope, mapped.httpStatus);
	}

	/**
	 * Builds and validates the error envelope; a malformed mapping degrades to a generic 500 body.
	 *
	 * **How to use:** `ApiExceptionFilter.buildEnvelope(mapped, correlationId)`.
	 * **Where to use:** the filter, and any code that answers an error outside it (a docs gate written as a hook).
	 * **Design:** SRP — the envelope shape lives in one place, validated by its Zod schema (rules/28).
	 */
	public static buildEnvelope(mapped: MappedError, correlationId: string): ApiErrorResponse {
		const candidate = ApiErrorResponseSchema.safeParse({
			success: false,
			error: {
				code: mapped.code,
				message: mapped.message,
				...(mapped.details !== undefined ? { details: mapped.details } : {}),
			},
			meta: { correlationId, timestamp: nowEpochMs() },
		});
		if (candidate.success) {
			return candidate.data;
		}
		return ApiErrorResponseSchema.parse({
			success: false,
			error: { code: ApiErrorCodes.INTERNAL_ERROR, message: STANDARD_ERROR_MESSAGES.INTERNAL_ERROR },
			meta: { correlationId, timestamp: nowEpochMs() },
		});
	}

	/**
	 * The envelope as plain JSON for the audit row.
	 *
	 * **Design:** SRP — one projection; pure.
	 */
	private static toJsonValue(envelope: ApiErrorResponse): JsonValue {
		const { details } = envelope.error;
		return {
			success: envelope.success,
			error: { code: envelope.error.code, message: envelope.error.message, ...(details !== undefined ? { details } : {}) },
			meta: { correlationId: envelope.meta.correlationId, timestamp: envelope.meta.timestamp },
		};
	}

	/**
	 * Every failed request is logged here, once, with the correlation id and — whenever the failure is an Error — its
	 * stack. An unexpected 5xx (a bug, a provider failure) is logged at `error`; a typed `AppError` 5xx (e.g. readiness
	 * 503 while draining) and every 4xx (the client's mistake) at `warn`, so expected conditions do not flood the error
	 * stream.
	 *
	 * **Design:** SRP — the log level decision and the line's fields; the writing is the product's logger.
	 */
	private logFailedRequest(exception: CaughtValue, mapped: MappedError, request: FastifyRequest, correlationId: string): void {
		const error: Error | undefined = exception instanceof Error ? exception : undefined;
		const userId = this._ports.userIdOf(request);
		const message = `HTTP ${request.method} ${redactUrl(request.url)} failed with ${String(mapped.httpStatus)} ${mapped.code}`;
		const log: FailedRequestLog = {
			context: LOG_CONTEXT,
			...(userId !== undefined ? { userId } : {}),
			metadata: {
				correlationId,
				httpStatus: mapped.httpStatus,
				errorCode: mapped.code,
				errorName: error?.name ?? "NonErrorThrown",
				errorMessage: this._ports.describeError(exception),
			},
			...(error?.stack !== undefined ? { trace: error.stack } : {}),
		};
		if (exception instanceof AppError || !isServerErrorStatus(mapped.httpStatus)) {
			this._ports.warn(message, log);
			return;
		}
		this._ports.error(message, log);
	}
}
