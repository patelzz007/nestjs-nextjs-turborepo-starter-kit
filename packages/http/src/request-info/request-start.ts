// ============================================
// request-info/request-start.ts — what every request carries from its first byte: its correlation id, client IP,
// User-Agent and CDN edge location, handed to the product's request scope
// ============================================
// On the Fastify adapter a Nest middleware runs (via middie) during `onRequest` against the RAW `IncomingMessage`.
// The correlation id is resolved through `correlationIdFor`, so it matches Fastify's `request.id` (a `genReqId` built
// on the same function) exactly, and it is echoed in `X-Correlation-Id`.
//
// Design: Template of one request start; WHERE the facts go is a port (`RequestScopeRunner` — the product's
// AsyncLocalStorage context, typically), so the kit never owns a context shape (Dependency Inversion). Structurally a
// `NestMiddleware` (`use(request, response, next)`) without importing Nest, so a product binds it with one subclass.

import type { IncomingMessage, ServerResponse } from "node:http";

import { readFirstHeader } from "@kit/core";
import { CORRELATION_ID_HEADER, correlationIdFor } from "@kit/core/node";

import type { TrustedProxies } from "./client-ip";
import { resolveClientIp } from "./client-ip";
import { readEdgeLocation, type RequestEdgeLocation } from "./edge-location";
import { readUserAgent } from "./user-agent-header";

/** The facts known when a request starts. */
export interface RequestStartSeed {
	readonly correlationId: string;
	/** The client's address, resolved through the trusted proxies. */
	readonly ip: string | undefined;
	/** The User-Agent, bounded. */
	readonly userAgent: string | undefined;
	/** Where the CDN edge located the client — only when the request came through a trusted proxy. */
	readonly edgeLocation: RequestEdgeLocation | undefined;
}

/** Opens the product's request scope with the start facts and runs the rest of the request inside it. */
export interface RequestScopeRunner {
	run(seed: RequestStartSeed, next: () => void): void;
}

/**
 * The request-start middleware: resolves the start facts, echoes the correlation id, and runs the rest of the request
 * inside the product's scope.
 *
 * **How to use:** `@Injectable() class RequestContextMiddleware extends RequestStartMiddleware implements NestMiddleware`
 * whose constructor calls `super(requestContext, new TrustedProxies(config.trustedProxies))`; then
 * `consumer.apply(RequestContextMiddleware).forRoutes("*")`.
 * **Where to use:** the first middleware of every HTTP app, before guards and interceptors.
 * **Design:** Template Method over an injected scope runner (DIP); Single Responsibility (start facts only).
 */
export class RequestStartMiddleware {
	private readonly _scope: RequestScopeRunner;
	private readonly _trustedProxies: TrustedProxies;

	/**
	 * Keeps the scope runner and the trusted proxies.
	 *
	 * **How to use:** see the class.
	 * **Where to use:** a product subclass's constructor.
	 * **Design:** constructor injection.
	 */
	public constructor(scope: RequestScopeRunner, trustedProxies: TrustedProxies) {
		this._scope = scope;
		this._trustedProxies = trustedProxies;
	}

	/**
	 * Echoes the correlation id, then runs `next` inside the scope opened with the start facts.
	 *
	 * **How to use:** called by the framework for each request.
	 * **Where to use:** middleware chains.
	 * **Design:** the template's one step sequence.
	 */
	public use(request: IncomingMessage, response: ServerResponse, next: () => void): void {
		const correlationId: string = correlationIdFor(request);
		response.setHeader(CORRELATION_ID_HEADER, correlationId);
		this._scope.run(
			{
				correlationId,
				ip: resolveClientIp(request.socket.remoteAddress, readFirstHeader(request.headers["x-forwarded-for"]), this._trustedProxies),
				userAgent: readUserAgent(request),
				edgeLocation: this.edgeLocationOf(request),
			},
			next,
		);
	}

	/**
	 * The CDN's geo headers — read only from a trusted proxy, so a direct client cannot claim a location.
	 *
	 * **Design:** security guard over header input.
	 */
	private edgeLocationOf(request: IncomingMessage): RequestEdgeLocation | undefined {
		const peer: string | undefined = request.socket.remoteAddress;
		return peer !== undefined && this._trustedProxies.isTrusted(peer) ? readEdgeLocation(request.headers) : undefined;
	}
}
