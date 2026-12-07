import { MissingResponseContractError, ResponseContractViolationError } from "@kit/core";
import { nowEpochMs, type ApiPaginatedMeta, type ApiResponseMeta, type DataValue, type PaginatedServiceResult } from "@kit/core/contracts";
import type { CallHandler, ExecutionContext, NestInterceptor } from "@nestjs/common";
import type { Reflector } from "@nestjs/core";
import type { FastifyRequest } from "fastify";
import { throwError, type Observable } from "rxjs";
import { map } from "rxjs/operators";

import { isEventStreamRequest } from "../event-stream/event-stream-request";
import { SKIP_ENVELOPE } from "../validation/skip-envelope.decorator";
import { getFileResponseContract, getResponseContract, type RouteResponseContract } from "../validation/zod-response.decorators";

/** Where the envelope's correlation id comes from: the product's request context. */
export interface CorrelationIdSource {
	resolveCorrelationId(raw: FastifyRequest["raw"]): string;
}

/** The single success envelope — `{ success, data, meta }`. */
interface SingleEnvelope {
	readonly success: true;
	readonly data: DataValue;
	readonly meta: ApiResponseMeta;
}

/** The paginated success envelope — `{ success, data: items, meta: { …pagination } }`. */
interface PaginatedEnvelope {
	readonly success: true;
	readonly data: readonly DataValue[];
	readonly meta: ApiPaginatedMeta;
}

/** What this interceptor sends: one of the two envelopes, or a raw body (`@ZodRawResponse`). */
type ResponseBody = SingleEnvelope | PaginatedEnvelope | DataValue;

/**
 * Turns every handler result into the wire body its RESPONSE CONTRACT
 * declares (ADR 022, `validation/zod-response.decorators.ts`):
 *
 * ```json
 * { "success": true, "data": { … }, "meta": { "correlationId": "…", "timestamp": 1790812800000 } }
 * { "success": true, "data": [ … ], "meta": { "limit": 20, "total": 100, "page": 1, "totalPages": 5,
 *   "nextCursor": null, "hasNext": true, "hasPrevious": false, "correlationId": "…", "timestamp": … } }
 * ```
 *
 * The result is parsed ONCE with the contract's schema: unknown keys are
 * stripped (an internal field never reaches the wire) and a mismatch throws
 * `ResponseContractViolationError` — the global exception filter logs it and
 * answers `500 INTERNAL_ERROR`. A JSON route WITHOUT a contract fails the same
 * way before its handler runs (`MissingResponseContractError`); the OpenAPI
 * e2e test keeps that from ever shipping.
 *
 * Pass-through (no contract, no envelope): `@Sse()` routes and
 * `text/event-stream` requests (frames are written to the socket directly) and
 * `@SkipEnvelope()` routes that write their own reply (binary downloads), and
 * `@ZodFileResponse()` routes (a declared, documented file download).
 *
 * **How to use:** `app.useGlobalInterceptors(new ResponseInterceptor(app.get(Reflector), correlationIds))`.
 * **Where to use:** the API bootstrap (global interceptor).
 * **Design:** NestJS interceptor enforcing the response contract (fail closed: no contract, no response).
 */
export class ResponseInterceptor implements NestInterceptor {
	private readonly _reflector: Pick<Reflector, "get" | "getAllAndOverride">;
	private readonly _correlation: CorrelationIdSource;

	/**
	 * Takes the reflector (route metadata) and the correlation-id source.
	 *
	 * **How to use:** see the class.
	 * **Where to use:** the bootstrap.
	 * **Design:** constructor injection of narrow views (Interface Segregation via `Pick`).
	 */
	public constructor(reflector: Pick<Reflector, "get" | "getAllAndOverride">, correlation: CorrelationIdSource) {
		this._reflector = reflector;
		this._correlation = correlation;
	}

	/**
	 * Parses the handler's result with its contract and wraps it in the envelope (streams and files pass through).
	 *
	 * **How to use:** called by NestJS for every request.
	 * **Where to use:** global interceptor chain.
	 * **Design:** interceptor step (single parse at the boundary).
	 */
	public intercept(context: ExecutionContext, next: CallHandler<DataValue>): Observable<ResponseBody> {
		if (isEventStreamRequest(context, this._reflector)) {
			return next.handle();
		}
		const request: FastifyRequest = context.switchToHttp().getRequest<FastifyRequest>();
		if (this._reflector.getAllAndOverride<boolean>(SKIP_ENVELOPE, [context.getHandler(), context.getClass()])) {
			return next.handle();
		}
		// A file download (`@ZodFileResponse`) wrote its own reply: the body is the file, not an envelope.
		if (getFileResponseContract(context.getHandler()) !== undefined) {
			return next.handle();
		}

		const route = `${context.getClass().name}.${context.getHandler().name}`;
		const contract: RouteResponseContract | undefined = getResponseContract(context.getHandler());
		if (contract === undefined) {
			return throwError(() => new MissingResponseContractError(route));
		}
		const correlationId: string = this._correlation.resolveCorrelationId(request.raw);

		return next.handle().pipe(map((result: DataValue): ResponseBody => ResponseInterceptor.toBody(contract, result, route, correlationId)));
	}

	/**
	 * Parse `result` with the contract (single pass) and wrap it in the declared envelope.
	 *
	 * **How to use:** `ResponseInterceptor.toBody(contract, result, "OrdersController.list", correlationId)`.
	 * **Where to use:** the interceptor, and tests of a route's wire shape.
	 * **Design:** pure static mapping (unknown keys stripped; a mismatch throws `ResponseContractViolationError`).
	 */
	public static toBody(contract: RouteResponseContract, result: DataValue, route: string, correlationId: string): ResponseBody {
		if (contract.kind === "paginated") {
			const page = contract.page.safeParse(result);
			if (!page.success) {
				throw new ResponseContractViolationError(route, page.error);
			}
			return ResponseInterceptor.paginatedEnvelope(page.data, correlationId);
		}
		const parsed = contract.schema.safeParse(result);
		if (!parsed.success) {
			throw new ResponseContractViolationError(route, parsed.error);
		}
		if (contract.kind === "raw") {
			return parsed.data;
		}
		return { success: true, data: parsed.data, meta: { correlationId, timestamp: nowEpochMs() } };
	}

	/**
	 * The paginated envelope: items as `data`, paging fields and request metadata as `meta`.
	 *
	 * **Design:** private static mapping (`totalIsCapped` only when true: backward-compatible shape).
	 */
	private static paginatedEnvelope(page: PaginatedServiceResult, correlationId: string): PaginatedEnvelope {
		const { items, limit, total, page: pageNumber, totalPages, nextCursor, hasNext, hasPrevious, totalIsCapped } = page;
		return {
			success: true,
			data: items,
			meta: {
				limit,
				total,
				page: pageNumber,
				totalPages,
				nextCursor,
				hasNext,
				hasPrevious,
				...(totalIsCapped === true ? { totalIsCapped } : {}),
				correlationId,
				timestamp: nowEpochMs(),
			},
		};
	}
}
