import { z } from "zod";

// ── Reading what a request presents ──────────────────────────────────────────────────────────────
// Headers and query parameters arrive as a value, a list of repeats, or nothing. These readers take the first value
// only, and only when it is not empty: a repeat never stands in for an empty first value.

/** A header's (or query parameter's) values as a list: its one value, its repeats, or none at all. */
const HeaderValuesSchema = z.union([z.string().transform((value: string): string[] => [value]), z.array(z.string())]).catch([]);

/** The prefix of an `Authorization` bearer credential. */
export const BEARER_PREFIX = "Bearer ";

/** What a header or query parameter can hold, as a Node/Fastify request types it. */
export type RawHeaderValue = string | readonly string[] | undefined;

/**
 * The first value of a header or query parameter, when present and not empty.
 *
 * **How to use:** `firstHeaderValue(request.headers["x-api-key"])`.
 * **Where to use:** every read of a single-valued header or query parameter.
 * **Design:** Pure function over a zod boundary (SRP); a malformed value reads as absent, never as a crash.
 */
export function firstHeaderValue(value: RawHeaderValue): string | undefined {
	return HeaderValuesSchema.parse(value)
		.slice(0, 1)
		.find((first: string): boolean => first.length > 0);
}

/**
 * The token of an `Authorization: Bearer <token>` header, or `undefined` when there is none. A blank bearer (`"Bearer "`,
 * sent by API tools whose token field is empty) counts as no bearer, so it never hides a valid session cookie.
 *
 * **How to use:** `readBearerToken(request.headers.authorization)`.
 * **Where to use:** access-token guards, before falling back to a cookie.
 * **Design:** Pure function (SRP).
 */
export function readBearerToken(authorization: string | undefined): string | undefined {
	if (authorization?.startsWith(BEARER_PREFIX) !== true) {
		return undefined;
	}
	const token: string = authorization.slice(BEARER_PREFIX.length).trim();
	return token.length > 0 ? token : undefined;
}

/** The request facts the readers below need. */
export interface HeaderSource {
	readonly headers: Readonly<Record<string, RawHeaderValue>>;
}

/**
 * Whether the request carries an explicit credential a cross-site page cannot attach: a Bearer token, or an API key
 * header (a custom header needs a CORS preflight the allowlist refuses).
 *
 * **How to use:** `carriesExplicitCredential(request, "x-api-key")`.
 * **Where to use:** CSRF defences, to exempt requests that cannot be forged from a browser.
 * **Design:** Pure function (SRP); the API-key header name is the product's.
 */
export function carriesExplicitCredential(request: HeaderSource, apiKeyHeader: string): boolean {
	const authorization = firstHeaderValue(request.headers.authorization);
	if (authorization?.toLowerCase().startsWith(BEARER_PREFIX.toLowerCase()) === true) {
		return true;
	}
	return firstHeaderValue(request.headers[apiKeyHeader.toLowerCase()]) !== undefined;
}

/**
 * The origin a request came from: its `Origin` header, else the origin of its `Referer`, else `undefined` (also for a
 * `Referer` that is not a URL).
 *
 * **How to use:** `requestOrigin(request)`, then compare with the allowlist.
 * **Where to use:** CSRF defences.
 * **Design:** Pure function (SRP).
 */
export function requestOrigin(request: HeaderSource): string | undefined {
	const origin = firstHeaderValue(request.headers.origin);
	if (origin !== undefined) {
		return origin;
	}
	const referer = firstHeaderValue(request.headers.referer);
	return referer === undefined || !URL.canParse(referer) ? undefined : new URL(referer).origin;
}
