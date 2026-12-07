import { Effect } from "effect";
import { HttpClient, HttpClientRequest, type HttpClientError, type HttpClientResponse } from "effect/http";
import { z } from "zod";

import {
	VendorRateLimitedError,
	VendorRejectedError,
	VendorResponseInvalidError,
	VendorServerError,
	VendorTransportError,
	type VendorCallContext,
	type VendorCallError,
} from "./vendor-errors";

/** The first status that is not a success. */
const HTTP_SUCCESS_END = 300;
/** The status a rate-limited vendor answers with. */
const HTTP_TOO_MANY_REQUESTS = 429;
/** The first server-error status. */
const HTTP_SERVER_ERROR_START = 500;
/** How much of a refusal's body a log line keeps: enough to read the vendor's message, never a whole page. */
export const MAX_REASON_LENGTH = 200;
const MILLISECONDS_PER_SECOND = 1000;
/** `Retry-After` in seconds (RFC 9110 §10.2.3 also allows an HTTP date). */
const RETRY_AFTER_SECONDS = /^(?<seconds>\d+)$/u;

/** Any JSON value: what a vendor body is before the operation's own schema reads it. */
const JsonBodySchema = z.json();

/**
 * Reads a `Retry-After` header into milliseconds from `now`: whole seconds or an HTTP date; null when absent or
 * unreadable (a past date counts as 0).
 *
 * **How to use:** `retryAfterMs(response.headers["retry-after"], Date.now())`.
 * **Where to use:** building a {@link VendorRateLimitedError}; exported for kits that read it from other places.
 * **Design:** SRP — parsing only; pure (the clock is a parameter), so it is tested without timers.
 */
export function retryAfterMs(header: string | undefined, now: number): number | null {
	if (header === undefined) {
		return null;
	}
	const seconds = RETRY_AFTER_SECONDS.exec(header.trim())?.groups?.seconds;
	if (seconds !== undefined) {
		return Number(seconds) * MILLISECONDS_PER_SECOND;
	}
	const at = Date.parse(header);
	return Number.isNaN(at) ? null : Math.max(0, at - now);
}

/**
 * The vendor error a non-success answer stands for, or null for a success. 429 is a rate limit, 5xx a server error,
 * every other non-2xx a refusal (with the start of the body as its reason).
 *
 * **How to use:** called by {@link sendJson} and {@link sendWithoutBody}; exported for kits with their own transport.
 * **Where to use:** right after a response arrives, before its body is trusted.
 * **Design:** SRP — status → error kind, pure; OCP — a new kind is one more branch here, nowhere else.
 */
export function errorForStatus(
	status: number,
	answer: { readonly body: string; readonly retryAfter: string | undefined; readonly now: number },
	context: VendorCallContext,
): VendorCallError | null {
	if (status < HTTP_SUCCESS_END) {
		return null;
	}
	if (status === HTTP_TOO_MANY_REQUESTS) {
		return new VendorRateLimitedError({ ...context, retryAfterMs: retryAfterMs(answer.retryAfter, answer.now) });
	}
	if (status >= HTTP_SERVER_ERROR_START) {
		return new VendorServerError({ ...context, status });
	}
	return new VendorRejectedError({ ...context, status, reason: answer.body.slice(0, MAX_REASON_LENGTH) });
}

/**
 * A transport-level failure of the HTTP client as a vendor error: only the failure's kind (`TransportError`,
 * `DecodeError`, …) is kept — no body, no headers, so nothing secret reaches a log.
 *
 * **Design:** SRP — one translation; Encapsulation — the client's error type stays inside this module.
 */
function transportError(error: HttpClientError.HttpClientError, context: VendorCallContext): VendorCallError {
	return new VendorTransportError({ ...context, reason: error.reason._tag });
}

/**
 * The Zod issues as one line (`path: message; …`, `(root)` for the whole value), for an unreadable-answer reason.
 *
 * **Design:** SRP — formatting only; pure.
 */
function issueSummary(error: z.ZodError): string {
	return error.issues.map((issue: z.core.$ZodIssue): string => `${issue.path.join(".") || "(root)"}: ${issue.message}`).join("; ");
}

/**
 * Sends the request and fails with the vendor error a non-success answer stands for; yields the response and its
 * body text otherwise.
 *
 * **Design:** SRP — the transport and status half shared by {@link sendJson} and {@link sendWithoutBody} (DRY);
 * DIP — reads the `HttpClient` service from context.
 */
function sendChecked(
	request: HttpClientRequest.HttpClientRequest,
	context: VendorCallContext,
): Effect.Effect<{ readonly response: HttpClientResponse.HttpClientResponse; readonly body: string }, VendorCallError, HttpClient.HttpClient> {
	return Effect.gen(function* () {
		const client = yield* HttpClient.HttpClient;
		const response = yield* client.execute(request).pipe(Effect.mapError((error: HttpClientError.HttpClientError): VendorCallError => transportError(error, context)));
		const body = yield* response.text.pipe(Effect.mapError((error: HttpClientError.HttpClientError): VendorCallError => transportError(error, context)));
		const failure = errorForStatus(response.status, { body, retryAfter: response.headers["retry-after"], now: Date.now() }, context);
		if (failure !== null) {
			return yield* Effect.fail(failure);
		}
		return { response, body };
	});
}

/**
 * Sends one request to a vendor and reads its JSON answer through `schema`. A transport failure, a non-2xx status,
 * a body that is not JSON, or JSON that fails the schema each become the matching {@link VendorCallError}.
 *
 * **How to use:** build the request with `HttpClientRequest` (and {@link withJsonBody}), then
 * `sendJson(request, ResponseSchema, { vendor, operation })`; wrap it in `withVendorPolicy` for time limit and retries.
 * **Where to use:** every vendor operation that answers JSON, inside an Effect kit. Needs an `HttpClient` in context
 * (`NodeHttpClient.layerUndici` in production, `scriptedHttpClient` in tests).
 * **Design:** SRP — send, check, parse; DIP — depends on the `HttpClient` service, not on undici or fetch; the
 * answer's shape is the caller's Zod schema (rules/28: Zod at every boundary).
 *
 * @example
 * const payment = yield* sendJson(HttpClientRequest.get(`/payment-requests/${id}`), PaymentRequestSchema, context);
 */
export function sendJson<TSchema extends z.ZodType>(
	request: HttpClientRequest.HttpClientRequest,
	schema: TSchema,
	context: VendorCallContext,
): Effect.Effect<z.output<TSchema>, VendorCallError, HttpClient.HttpClient> {
	return Effect.gen(function* () {
		const { body } = yield* sendChecked(request, context);
		let json: z.output<typeof JsonBodySchema>;
		try {
			json = JsonBodySchema.parse(JSON.parse(body));
		} catch {
			return yield* Effect.fail(new VendorResponseInvalidError({ ...context, reason: "the answer is not JSON" }));
		}
		const parsed = schema.safeParse(json);
		if (!parsed.success) {
			return yield* Effect.fail(new VendorResponseInvalidError({ ...context, reason: issueSummary(parsed.error) }));
		}
		return parsed.data;
	});
}

/**
 * Sends one request and yields its answer as text (a plain-text or line-based API); fails like {@link sendJson} on a
 * transport failure or a non-2xx status. The caller parses the text.
 *
 * **How to use:** `sendText(HttpClientRequest.get(`/range/${prefix}`), context)`, wrapped in `withVendorPolicy`.
 * **Where to use:** vendor operations whose answer is not JSON (Have I Been Pwned's range API).
 * **Design:** ISP — callers of a text API pass no schema; SRP — the status half is shared with every sender.
 */
export function sendText(request: HttpClientRequest.HttpClientRequest, context: VendorCallContext): Effect.Effect<string, VendorCallError, HttpClient.HttpClient> {
	return Effect.map(sendChecked(request, context), ({ body }): string => body);
}

/**
 * Sends one request whose success has no body worth reading (HTTP 204, or an acknowledgement); fails like
 * {@link sendJson} on a transport failure or a non-2xx status.
 *
 * **How to use:** `sendWithoutBody(HttpClientRequest.delete(`/webhooks/${id}`), context)`, wrapped in
 * `withVendorPolicy` like any call.
 * **Where to use:** deletes and acknowledgements inside an Effect kit; needs an `HttpClient` in context.
 * **Design:** ISP — callers that need no body do not pass a schema.
 */
export function sendWithoutBody(request: HttpClientRequest.HttpClientRequest, context: VendorCallContext): Effect.Effect<void, VendorCallError, HttpClient.HttpClient> {
	return Effect.asVoid(sendChecked(request, context));
}

/**
 * A request body that serialises to JSON: JSON values, where an object member may also be `undefined` (left out by
 * `JSON.stringify`, so an optional field a caller did not set is simply not sent — what Zod's `.optional()` types say).
 */
export type JsonBody = string | number | boolean | null | readonly JsonBody[] | { readonly [key: string]: JsonBody | undefined };

/**
 * Sets a JSON body (`application/json`, the value serialised once). Encoding a JSON value cannot fail, so unlike
 * `HttpClientRequest.bodyJson` this needs no error channel. An `undefined` object member is left out.
 *
 * **How to use:** `withJsonBody(HttpClientRequest.post("/emails"), { to, subject })`.
 * **Where to use:** building a vendor request in an Effect kit.
 * **Design:** SRP — one transformation; the body type is {@link JsonBody}, so only serialisable data is accepted.
 */
export function withJsonBody(request: HttpClientRequest.HttpClientRequest, body: JsonBody): HttpClientRequest.HttpClientRequest {
	return HttpClientRequest.bodyText(request, JSON.stringify(body), "application/json");
}

/** A query parameter's value: written as text; an absent (undefined or null) one is left out. */
export type QueryValue = string | number | boolean | null | undefined;

/**
 * Sets the query parameters a list or filter call takes, leaving out the absent ones, so a caller can pass its optional
 * filters straight through. A repeated parameter is an array value (`location_ids[]`-style APIs name it themselves).
 *
 * **How to use:** `withQuery(HttpClientRequest.get("/charges"), { per_page: 50, cursor: input.cursor })`.
 * **Where to use:** building a vendor request with query parameters in an Effect kit.
 * **Design:** SRP — one transformation; the absent-value rule lives here once for every kit (DRY).
 */
export function withQuery(
	request: HttpClientRequest.HttpClientRequest,
	query: Readonly<Record<string, QueryValue | readonly QueryValue[]>>,
): HttpClientRequest.HttpClientRequest {
	const entries = Object.entries(query).flatMap(([name, value]: [string, QueryValue | readonly QueryValue[]]): (readonly [string, string])[] =>
		[value]
			.flat()
			.filter((item: QueryValue): item is string | number | boolean => item !== undefined && item !== null)
			.map((item: string | number | boolean): readonly [string, string] => [name, String(item)]),
	);
	return HttpClientRequest.setUrlParams(request, entries);
}
