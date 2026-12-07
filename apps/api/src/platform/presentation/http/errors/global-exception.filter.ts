import { Catch } from "@nestjs/common";
import { HttpAdapterHost } from "@nestjs/core";
import type { FastifyRequest } from "fastify";
import type { CaughtValue } from "@workspace/shared";

import { ApiExceptionFilter, type ApiFailureRecord, type FailedRequestLog } from "@kit/http";

import { TypedConfigService } from "../../../../config/typed-config.service";
import { AuditTrailService } from "../../../infrastructure/audit/audit-trail.service";
import { RequestContextService } from "../../../infrastructure/context/request-context";
import { LogService } from "@kit/logging";
import { readCaughtErrorMessage } from "@kit/core";
import { API_EXCEPTION_MAPPER } from "./map-domain-error";

/**
 * The API's global exception filter: `@kit/http`'s `ApiExceptionFilter` bound to the API's mapper (domain errors,
 * Prisma), its request context (ADR 017: the correlation id, or for failures raised before the context middleware ran
 * the same per-request id Fastify's genReqId used), its audit trail (docs/adr/025-global-http-audit-log.md: every
 * failed state-changing request gets its `AuditLog` row before the response is sent) and its logger.
 *
 * **How to use:** registered once as `APP_FILTER` in `AppModule`; tests construct it with the same five services.
 * **Where to use:** the API's root module only. See docs/technical/api/errors.md.
 * **Design:** Inheritance — a thin subclass that only adapts Nest-injected services to the kit filter's ports (DIP:
 * the kit depends on ports, the API supplies them); Polymorphism — Nest treats it as any `ExceptionFilter`.
 */
@Catch()
export class GlobalExceptionFilter extends ApiExceptionFilter {
	/**
	 * Binds the kit filter to the API's services.
	 *
	 * **How to use:** Nest injects the five services; a test passes its own instances.
	 * **Where to use:** `APP_FILTER` and filter tests.
	 * **Design:** Adapter — maps each service onto one port.
	 */
	public constructor(
		httpAdapterHost: HttpAdapterHost,
		logService: LogService,
		requestContext: RequestContextService,
		auditTrail: AuditTrailService,
		config: TypedConfigService,
	) {
		super(httpAdapterHost, {
			mapper: API_EXCEPTION_MAPPER,
			exposeInternalErrors: config.runtime.isDevelopment,
			correlationIdOf: (request: FastifyRequest): string => requestContext.resolveCorrelationId(request.raw),
			userIdOf: (request: FastifyRequest): string | undefined => request.user?.sub,
			describeError: (exception: CaughtValue): string => readCaughtErrorMessage(exception),
			recordFailure: (request: FastifyRequest, failure: ApiFailureRecord): Promise<void> => auditTrail.recordFailure(request, failure),
			warn: (message: string, log: FailedRequestLog): void => {
				logService.warn(message, log);
			},
			error: (message: string, log: FailedRequestLog): void => {
				logService.error(message, log);
			},
		});
	}
}
