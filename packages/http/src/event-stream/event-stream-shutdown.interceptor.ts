import { Inject, Injectable, type CallHandler, type ExecutionContext, type NestInterceptor } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { takeUntil, type Observable } from "rxjs";

import { isEventStreamRequest } from "./event-stream-request";
import { HttpServerClosing } from "./http-server-closing";

/**
 * Ends every event stream (`@Sse()`) when the HTTP server starts closing.
 *
 * An event stream never finishes on its own (a keep-alive `ping` interval keeps it open for as long as the client
 * listens), so without this a graceful shutdown waited on every open browser tab until the shutdown timeout cut it.
 * The client's `EventSource` reconnects, and since Fastify answers every request that arrives while closing with
 * 503, it reaches another instance (ADR 095).
 *
 * **How to use:** `{ provide: APP_INTERCEPTOR, useClass: EventStreamShutdownInterceptor }`.
 * **Where to use:** the API's root module (global interceptor).
 * **Design:** NestJS interceptor (cross-cutting concern kept out of every SSE handler).
 */
@Injectable()
export class EventStreamShutdownInterceptor implements NestInterceptor {
	private readonly _reflector: Pick<Reflector, "get">;
	private readonly _server: Pick<HttpServerClosing, "closing">;

	/**
	 * Takes the reflector (to spot `@Sse()` handlers) and the closing signal.
	 *
	 * **How to use:** resolved by NestJS; tests pass fakes.
	 * **Where to use:** the root module's providers.
	 * **Design:** constructor injection of narrow views (Interface Segregation via `Pick`).
	 */
	public constructor(@Inject(Reflector) reflector: Pick<Reflector, "get">, @Inject(HttpServerClosing) server: Pick<HttpServerClosing, "closing">) {
		this._reflector = reflector;
		this._server = server;
	}

	/**
	 * Completes an event stream when the server starts closing; other responses pass through untouched.
	 *
	 * **How to use:** called by NestJS for every request.
	 * **Where to use:** global interceptor chain.
	 * **Design:** interceptor step (`takeUntil` the shared signal).
	 */
	public intercept<T>(context: ExecutionContext, next: CallHandler<T>): Observable<T> {
		if (!isEventStreamRequest(context, this._reflector)) {
			return next.handle();
		}
		return next.handle().pipe(takeUntil(this._server.closing));
	}
}
