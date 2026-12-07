// ============================================
// presented-key.ts — where a request carries its API key
// ============================================
// Design: pure functions over plain header values (no framework request type — Dependency Inversion: any server can
// hand its headers over). Header shapes are parsed with zod, never with runtime `typeof` checks.

import { z } from "zod";

/** A request header as HTTP servers hand it over: absent, one value, or repeated. */
export type HeaderValue = string | readonly string[] | undefined;

/** The headers a key may arrive in. */
export interface ApiKeyHeaders {
	readonly authorization?: HeaderValue;
	/** The `X-API-Key` header. */
	readonly apiKeyHeader?: HeaderValue;
}

/** The `Bearer ` scheme prefix of an `Authorization` header. */
const BEARER_PREFIX = "Bearer ";

/** JWTs are three base64url segments separated by dots. */
const JWT_SEGMENTS = 3;

/** A header's values as a list: its one value, its repeats, or none at all. */
const HeaderValuesSchema = z.union([z.string().transform((value: string): string[] => [value]), z.array(z.string())]).catch([]);

/**
 * The first value of a header when it is present and not empty (a repeat never stands in for an empty first value).
 *
 * **How to use:** `firstHeaderValue(request.headers["x-api-key"])`.
 * **Where to use:** reading any single-valued header Node may hand over as a list.
 * **Design:** pure function; the shape is parsed with zod.
 */
export function firstHeaderValue(value: HeaderValue): string | undefined {
	return HeaderValuesSchema.parse(value)
		.slice(0, 1)
		.find((first: string): boolean => first.length > 0);
}

/**
 * A raw key from `Authorization: Bearer <key>`, else from `X-API-Key`; undefined when neither carries one.
 *
 * **How to use:** `extractApiKey({ authorization: headers.authorization, apiKeyHeader: headers["x-api-key"] })`.
 * **Where to use:** an API-key guard, before verifying.
 * **Design:** pure function (the precedence rule lives here once).
 */
export function extractApiKey(headers: ApiKeyHeaders): string | undefined {
	const authorization = firstHeaderValue(headers.authorization);
	if (authorization?.startsWith(BEARER_PREFIX) === true) {
		const bearer = authorization.slice(BEARER_PREFIX.length);
		if (bearer.length > 0) {
			return bearer;
		}
	}
	return firstHeaderValue(headers.apiKeyHeader);
}

/**
 * Whether a bearer token is a JWT (three dot-separated segments) rather than an API key.
 *
 * **How to use:** `if (isJwtShapedToken(token)) leaveToSessionAuth()`.
 * **Where to use:** routes that accept both session JWTs and API keys.
 * **Design:** pure predicate.
 */
export function isJwtShapedToken(token: string): boolean {
	return token.split(".").length === JWT_SEGMENTS;
}
