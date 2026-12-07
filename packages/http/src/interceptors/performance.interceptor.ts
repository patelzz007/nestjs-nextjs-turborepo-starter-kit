import { Inject, Injectable, type NestInterceptor, type ExecutionContext, type CallHandler, Logger } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { FastifyRequest } from "fastify";
import { type Observable, tap } from "rxjs";

import { isEventStreamRequest } from "../event-stream/event-stream-request";

/** A request slower than this is logged as slow. */
export const SLOW_REQUEST_THRESHOLD_MS = 1000;

/**
 * Performance monitoring interceptor that tracks API response times.
 *
 * Logs slow requests (> {@link SLOW_REQUEST_THRESHOLD_MS}) once, when their response is produced.
 * Event streams (`@Sse()` routes, `text/event-stream` requests) are not timed: they stay open for as long
 * as the client listens, by design, so their "duration" is a session length, not a slow response, and every
 * frame would otherwise be reported as one.
 *
 * **How to use:** `{ provide: APP_INTERCEPTOR, useClass: PerformanceInterceptor }`.
 * **Where to use:** the API's root module (global interceptor).
 * **Design:** NestJS interceptor (cross-cutting timing kept out of handlers).
 */
@Injectable()
export class PerformanceInterceptor implements NestInterceptor {
	private readonly _logger: Logger = new Logger(PerformanceInterceptor.name);
	private readonly _reflector: Pick<Reflector, "get">;

	/**
	 * Takes the reflector, to spot `@Sse()` handlers.
	 *
	 * **How to use:** resolved by NestJS; tests pass a fake.
	 * **Where to use:** the root module's providers.
	 * **Design:** constructor injection of a narrow view (`Pick`).
	 */
	public constructor(@Inject(Reflector) reflector: Pick<Reflector, "get">) {
		this._reflector = reflector;
	}

	/**
	 * Logs a response slower than {@link SLOW_REQUEST_THRESHOLD_MS}; event streams are not timed.
	 *
	 * **How to use:** called by NestJS for every request.
	 * **Where to use:** global interceptor chain.
	 * **Design:** interceptor step (side-effect-only `tap`; the response is unchanged).
	 */
	public intercept<T>(context: ExecutionContext, next: CallHandler<T>): Observable<T> {
		if (isEventStreamRequest(context, this._reflector)) {
			return next.handle();
		}
		const request: FastifyRequest = context.switchToHttp().getRequest<FastifyRequest>();
		const startTime: number = Date.now();
		const method: string = request.method;
		const url: string = request.url;

		return next.handle().pipe(
			tap({
				next: (): void => {
					const duration: number = Date.now() - startTime;
					if (duration > SLOW_REQUEST_THRESHOLD_MS) {
						this._logger.warn(`Slow request: ${method} ${url} took ${String(duration)}ms`);
					}
				},
			}),
		);
	}
}
