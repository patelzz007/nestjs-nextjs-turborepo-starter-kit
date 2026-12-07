// ============================================
// nest/idempotency.interceptor.ts — HTTP-layer idempotency for routes marked `@IdempotentRoute()`
// ============================================
// Registered GLOBALLY, between the product's audit and response interceptors, so it sees — and stores — the exact
// wire body the response interceptor produced, and a replay skips the handler AND the response contract entirely.
// Routes without the marker pass straight through.
//
// - No `Idempotency-Key` header → the request runs normally (unless the route says `required: true` → 400).
// - The key is namespaced by the product's scope (server-verified principal, tenant, route template); the
//   fingerprint is method + URL + canonical JSON body. A non-JSON body is refused (415).
// - First request with a key → runs; the successful response is stored under the request's lease (fencing token).
// - Identical retry → the stored response is replayed WITHOUT running the handler, with `Idempotent-Replayed: true`
//   and a fresh `meta` (this request's correlation id and time).
// - Same key, different request → 409 IDEMPOTENCY_KEY_REUSED.
// - Same key while the first request is still running → the ledger waits on the key's lock and replays (or runs, if
//   the first one failed); still running after its wait → 409 IDEMPOTENCY_REQUEST_IN_PROGRESS.
// - Handler failure → the key is released (errors are not cached).
// - Storing the response fails AFTER the handler succeeded → the key is NOT released (a retry would run the side
//   effect again): the lease keeps duplicates out until it expires, the failure is logged at `error`, and the client
//   still receives the real response.
//
// Design: Interceptor (AOP — the routes know nothing of idempotency); DIP — the ledger and the product's answers come
// in through two ports (`IDEMPOTENCY_LEDGER`, `IDEMPOTENCY_HTTP_PORTS`); ISP — the ledger port is only begin / complete
// / release.

import { Inject, Injectable, Logger, type CallHandler, type ExecutionContext, type NestInterceptor } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { caughtErrorLogFields, readFirstHeader } from "@kit/core";
import { CaughtValueSchema, JsonValueSchema, nowEpochMs, type DataValue, type JsonValue } from "@kit/core/contracts";
import { catchError, concatMap, defer, finalize, from, of, throwError, type Observable } from "rxjs";
import { z } from "zod";

import { IDEMPOTENCY_KEY_HEADER, IDEMPOTENT_REPLAYED_HEADER } from "../contracts/index";
import { IdempotencyKeyRequiredError, IdempotencyResponseNotStorableError } from "../errors";
import type { IdempotencyBeginResult, IdempotencyHeldLease, IdempotencyLedger } from "../ledger";
import { hashIdempotentRequest, parseIdempotencyKeyHeader, readIdempotentRequestBody, type IdempotencyKey, type ParsedRequestBody } from "../request";
import { IDEMPOTENT_OPTIONS_METADATA, type IdempotentOptions } from "./idempotent-route.decorator";

/** Injection token: the {@link IdempotencyLedgerPort} (the product's `IdempotencyLedger`). */
export const IDEMPOTENCY_LEDGER = "IDEMPOTENCY_LEDGER";

/** Injection token: the product's {@link IdempotencyHttpPorts}. */
export const IDEMPOTENCY_HTTP_PORTS = "IDEMPOTENCY_HTTP_PORTS";

/** The ledger calls the interceptor makes. */
export type IdempotencyLedgerPort = Pick<IdempotencyLedger, "begin" | "complete" | "release">;

/** The request fields the interceptor reads (a Fastify request satisfies it). */
export interface IdempotentHttpRequest {
	/** The request headers (the key and the content type are read). */
	readonly headers: Readonly<Record<string, string | readonly string[] | undefined>>;
	/** `POST`, `PUT`, … */
	readonly method: string;
	/** The request URL (path and query). */
	readonly url: string;
	/** The parsed body (`undefined` / `null` when there is none). */
	readonly body?: DataValue | object;
	/** The route the router matched (`url` is its template), when it did. */
	readonly routeOptions?: { readonly url?: string | undefined };
}

/** The reply call the interceptor makes (a Fastify reply satisfies it). */
export interface IdempotentHttpReply {
	/** Sets a response header. */
	header(name: string, value: string): object;
}

/** The product's answers the interceptor needs. */
export interface IdempotencyHttpPorts {
	/** The key's namespace for this request: the server-verified principal, tenant and route (never raw headers). */
	scopeOf(request: IdempotentHttpRequest, routeTemplate: string): string;
	/** This request's correlation id, for the log lines (`undefined` outside a request context). */
	correlationId(): string | undefined;
	/** The correlation id a replayed envelope carries (this request's, never the original's). */
	replayCorrelationId(request: IdempotentHttpRequest): string;
	/** The wire form of a handler's result, exactly as it will be sent; `null` when it has none (not storable). */
	toStorableBody(result: DataValue): JsonValue | null;
}

/** What the interceptor needs to talk to the ledger for one request. */
interface IdempotentCall {
	/** The key's namespace. */
	readonly scope: string;
	/** The client's key. */
	readonly key: IdempotencyKey;
	/** The request fingerprint. */
	readonly requestHash: string;
}

/** A stored success envelope: its `meta` is re-stamped with the replaying request's correlation id and time. */
const EnvelopeWithMetaSchema = z.looseObject({ meta: z.looseObject({ correlationId: z.string(), timestamp: z.number() }) });

/**
 * HTTP idempotency for routes marked {@link IdempotentRoute} (see the file header for the exact semantics).
 *
 * **How to use:** register it globally (`{ provide: APP_INTERCEPTOR, useClass: IdempotencyInterceptor }`) after the
 * audit and before the response interceptor, and provide `IDEMPOTENCY_LEDGER` and `IDEMPOTENCY_HTTP_PORTS`.
 * **Where to use:** once per NestJS (Fastify) application.
 * **Design:** Interceptor (AOP) + ports (DIP, ISP).
 */
@Injectable()
export class IdempotencyInterceptor implements NestInterceptor<DataValue, DataValue> {
	private readonly _logger: Logger = new Logger(IdempotencyInterceptor.name);

	private readonly _reflector: Reflector;

	private readonly _ledger: IdempotencyLedgerPort;

	private readonly _ports: IdempotencyHttpPorts;

	/**
	 * Binds the reflector, the ledger and the product's ports.
	 *
	 * **How to use:** Nest injects all three; tests pass fakes.
	 * **Where to use:** the application's interceptor registration.
	 * **Design:** Constructor injection.
	 */
	public constructor(reflector: Reflector, @Inject(IDEMPOTENCY_LEDGER) ledger: IdempotencyLedgerPort, @Inject(IDEMPOTENCY_HTTP_PORTS) ports: IdempotencyHttpPorts) {
		this._reflector = reflector;
		this._ledger = ledger;
		this._ports = ports;
	}

	/**
	 * Passes unmarked routes through; runs the idempotency protocol for marked ones. Header and scope errors surface as
	 * observable errors (the exception filter answers them), never synchronous throws.
	 *
	 * **How to use:** Nest calls it.
	 * **Where to use:** the interceptor chain.
	 * **Design:** Interceptor entry point.
	 */
	public intercept(context: ExecutionContext, next: CallHandler<DataValue>): Observable<DataValue> {
		const options: IdempotentOptions | undefined = this._reflector.getAllAndOverride<IdempotentOptions | undefined>(IDEMPOTENT_OPTIONS_METADATA, [
			context.getHandler(),
			context.getClass(),
		]);
		if (options === undefined) {
			return next.handle();
		}
		return defer((): Observable<DataValue> => this.handle(context, next, options));
	}

	/**
	 * Begins on the ledger, then replays, or runs the handler and stores / releases.
	 *
	 * **Design:** The protocol, as an observable pipeline.
	 */
	private handle(context: ExecutionContext, next: CallHandler<DataValue>, options: IdempotentOptions): Observable<DataValue> {
		const request: IdempotentHttpRequest = context.switchToHttp().getRequest<IdempotentHttpRequest>();
		const reply: IdempotentHttpReply = context.switchToHttp().getResponse<IdempotentHttpReply>();

		const key: IdempotencyKey | undefined = parseIdempotencyKeyHeader(request.headers[IDEMPOTENCY_KEY_HEADER.toLowerCase()]);
		if (key === undefined) {
			if (options.required) {
				throw new IdempotencyKeyRequiredError();
			}
			return next.handle();
		}

		const call: IdempotentCall = this.describeCall(request, key);

		return from(this._ledger.begin(call.scope, call.key, call.requestHash)).pipe(
			concatMap((outcome: IdempotencyBeginResult): Observable<DataValue> => {
				if (outcome.kind === "replay") {
					reply.header(IDEMPOTENT_REPLAYED_HEADER, "true");
					return of(this.restampMeta(outcome.responseBody, request));
				}
				const lease: IdempotencyHeldLease = outcome.lease;
				return next.handle().pipe(
					// Placed BEFORE the store step: only a HANDLER failure releases the key.
					catchError((error: Error): Observable<DataValue> =>
						from(this.releaseAfterFailure(call, lease)).pipe(concatMap((): Observable<DataValue> => throwError(() => error))),
					),
					concatMap((result: DataValue): Observable<DataValue> => from(this.storeAfterSuccess(call, lease, result))),
					// A cancelled request (client gone) still frees the key lock; `release` is idempotent.
					finalize((): void => {
						void lease.lock.release();
					}),
				);
			}),
		);
	}

	/**
	 * Scope + fingerprint for this request.
	 *
	 * **Design:** Mapper (request → ledger call).
	 */
	private describeCall(request: IdempotentHttpRequest, key: IdempotencyKey): IdempotentCall {
		const routeTemplate: string = request.routeOptions?.url ?? request.url;
		const body = readIdempotentRequestBody({ contentType: readFirstHeader(request.headers["content-type"]), body: IdempotencyInterceptor.parseBody(request) });
		return {
			scope: this._ports.scopeOf(request, routeTemplate),
			key,
			requestHash: hashIdempotentRequest({ method: request.method, url: request.url, body }),
		};
	}

	/**
	 * The JSON boundary check of the request body (the framework has already parsed JSON bodies).
	 *
	 * **Design:** zod boundary.
	 */
	private static parseBody(request: IdempotentHttpRequest): ParsedRequestBody {
		if (request.body === undefined || request.body === null) {
			return { kind: "absent" };
		}
		const json = JsonValueSchema.safeParse(request.body);
		return json.success ? { kind: "json", value: json.data } : { kind: "not_json" };
	}

	/**
	 * Persists the wire body. Never releases the key: the side effect already happened. A failure here is logged at
	 * `error` (not swallowed) and the client receives the real result.
	 *
	 * **Design:** Fail-safe store (duplicates kept out by the lease).
	 */
	private async storeAfterSuccess(call: IdempotentCall, lease: IdempotencyHeldLease, result: DataValue): Promise<DataValue> {
		try {
			const outcome = await this._ledger.complete(call.scope, call.key, lease, this.storableBody(result));
			if (outcome === "lease_lost") {
				// The handler outlived its lease and a retry may have taken the key over — a duplicate execution may
				// have happened. Loud by design.
				this._logger.error({ event: "idempotency.lease_lost", scope: call.scope, correlationId: this._ports.correlationId() });
			}
		} catch (error) {
			this._logger.error({
				event: "idempotency.store_failed",
				scope: call.scope,
				correlationId: this._ports.correlationId(),
				...caughtErrorLogFields(CaughtValueSchema.safeParse(error).data),
			});
		} finally {
			// `complete` releases the lock itself; this covers a body that could not even be prepared for storing.
			await lease.lock.release();
		}
		return result;
	}

	/**
	 * Releases the lease after a handler failure; the original failure always reaches the client.
	 *
	 * **Design:** Best-effort compensation (the lease also expires on its own).
	 */
	private async releaseAfterFailure(call: IdempotentCall, lease: IdempotencyHeldLease): Promise<void> {
		try {
			await this._ledger.release(call.scope, call.key, lease);
		} catch (error) {
			this._logger.error({
				event: "idempotency.release_failed",
				scope: call.scope,
				correlationId: this._ports.correlationId(),
				...caughtErrorLogFields(CaughtValueSchema.safeParse(error).data),
			});
		}
	}

	/**
	 * The product's wire form of the result; a value with no JSON form is a programming error on an idempotent route.
	 *
	 * **Design:** Guard over the port's answer.
	 */
	private storableBody(result: DataValue): JsonValue {
		const body: JsonValue | null = this._ports.toStorableBody(result);
		if (body === null) {
			throw new IdempotencyResponseNotStorableError();
		}
		return body;
	}

	/**
	 * A replayed envelope carries THIS request's correlation id and timestamp, not the original's (a body without an
	 * envelope `meta` is replayed as stored).
	 *
	 * **Design:** Mapper over the stored body.
	 */
	private restampMeta(body: JsonValue, request: IdempotentHttpRequest): JsonValue {
		const envelope = EnvelopeWithMetaSchema.safeParse(body);
		if (!envelope.success) {
			return body;
		}
		const correlationId: string = this._ports.replayCorrelationId(request);
		return JsonValueSchema.parse({ ...envelope.data, meta: { ...envelope.data.meta, correlationId, timestamp: nowEpochMs() } });
	}
}
