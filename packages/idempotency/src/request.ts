import { createHash } from "node:crypto";

import { ValidationError } from "@kit/core";
import { ApiErrorCodes, isArrayValue, isJsonPrimitive, type JsonValue } from "@kit/core/contracts";
import { z } from "zod";

import { IDEMPOTENCY_KEY_HEADER } from "./contracts";
import { IdempotencyPrincipalRequiredError, IdempotencyUnsupportedContentTypeError } from "./errors";

/** Key length bounds — long enough for a UUID/ULID, bounded to a `VarChar(128)` column. */
export const IDEMPOTENCY_KEY_MIN_LENGTH = 8;
export const IDEMPOTENCY_KEY_MAX_LENGTH = 128;

/**
 * Client-generated idempotency key. Opaque to the server; a UUIDv4/ULID is the recommended value. Restricted to
 * URL-safe characters so it can never smuggle separators into the stored scope or a log line.
 */
export const IdempotencyKeySchema = z
	.string()
	.trim()
	.min(IDEMPOTENCY_KEY_MIN_LENGTH)
	.max(IDEMPOTENCY_KEY_MAX_LENGTH)
	.regex(/^[A-Za-z0-9._:-]+$/u);

export type IdempotencyKey = z.output<typeof IdempotencyKeySchema>;

/**
 * Parse the raw header value. `undefined` when absent; a 400 `VALIDATION_ERROR` when present but malformed (or sent more than once).
 *
 * **How to use:** `const key = parseIdempotencyKeyHeader(request.headers["idempotency-key"])`.
 * **Where to use:** the idempotency interceptor, first.
 * **Design:** zod-validated boundary parser (a repeated header is refused, never joined).
 */
export function parseIdempotencyKeyHeader(raw: string | readonly string[] | undefined): IdempotencyKey | undefined {
	if (raw === undefined) {
		return undefined;
	}
	const single = z.string().safeParse(raw);
	const parsed = single.success ? IdempotencyKeySchema.safeParse(single.data) : undefined;
	if (parsed?.success !== true) {
		throw new ValidationError({
			message: `${IDEMPOTENCY_KEY_HEADER} must be a single value of ${String(IDEMPOTENCY_KEY_MIN_LENGTH)}-${String(IDEMPOTENCY_KEY_MAX_LENGTH)} characters from [A-Za-z0-9._:-].`,
			details: { issues: [{ path: IDEMPOTENCY_KEY_HEADER, message: "Invalid idempotency key", code: ApiErrorCodes.VALIDATION_ERROR }] },
		});
	}
	return parsed.data;
}

/**
 * Deterministic JSON serialization: object keys sorted recursively so `{a,b}` and `{b,a}` hash identically.
 *
 * **How to use:** `createHash("sha256").update(canonicalJson(value))`.
 * **Where to use:** hashing a JSON value whose key order must not matter.
 * **Design:** pure recursive serialiser.
 */
export function canonicalJson(value: JsonValue): string {
	if (isJsonPrimitive(value)) {
		return JSON.stringify(value);
	}
	if (isArrayValue(value)) {
		return `[${value.map((item: JsonValue): string => canonicalJson(item)).join(",")}]`;
	}
	const entries: string[] = Object.entries(value)
		.toSorted(([left], [right]): number => (left < right ? -1 : 1))
		.map(([key, item]): string => `${JSON.stringify(key)}:${canonicalJson(item)}`);
	return `{${entries.join(",")}}`;
}

/** The request body as far as idempotency is concerned: absent, or canonical JSON. */
export type IdempotentRequestBody = { readonly kind: "none" } | { readonly kind: "json"; readonly value: JsonValue };

/** What identifies "the same request" for idempotency purposes. */
export interface IdempotentRequestFingerprint {
	readonly method: string;
	/** Concrete request URL including path parameters and query string. */
	readonly url: string;
	readonly body: IdempotentRequestBody;
}

/**
 * SHA-256 (hex) of the canonical request fingerprint — stored, compared, never reversed.
 *
 * **How to use:** `const requestHash = hashIdempotentRequest({ method, url, body })`.
 * **Where to use:** the idempotency interceptor, before `ledger.begin`.
 * **Design:** pure hash over a canonical form (method case-folded, body canonicalised).
 */
export function hashIdempotentRequest(fingerprint: IdempotentRequestFingerprint): string {
	const body: JsonValue = fingerprint.body.kind === "none" ? { kind: "none" } : { kind: "json", value: fingerprint.body.value };
	const canonical: string = canonicalJson({ method: fingerprint.method.toUpperCase(), url: fingerprint.url, body });
	return createHash("sha256").update(canonical).digest("hex");
}

/** `application/json` or a `+json` structured syntax suffix, ignoring parameters (`; charset=utf-8`). */
const JSON_MEDIA_TYPE = /^application\/(?:[a-z0-9.+-]+\+)?json$/u;

/** A request body after the JSON boundary check (parsed once, by the caller). */
export type ParsedRequestBody = { readonly kind: "absent" } | { readonly kind: "json"; readonly value: JsonValue } | { readonly kind: "not_json" };

/** The parts of a request the body fingerprint needs. */
export interface IdempotentRequestBodySource {
	readonly contentType: string | undefined;
	readonly body: ParsedRequestBody;
}

/**
 * The media type of a `Content-Type` value, lower-cased and without parameters; empty when there is none.
 *
 * **Design:** private normaliser.
 */
function mediaTypeOf(contentType: string | undefined): string {
	return (contentType ?? "").replace(/;.*$/su, "").trim().toLowerCase();
}

/**
 * Fingerprintable body of a request. A JSON body is canonicalized; no body is `none`. Anything else (multipart
 * uploads, form posts, raw bytes) is REFUSED with 415 — it cannot be canonicalized, and treating it as "no body"
 * would make two different uploads look identical and replay the wrong response.
 *
 * **How to use:** `const body = readIdempotentRequestBody({ contentType, body: parsedBody })`.
 * **Where to use:** the idempotency interceptor, building the fingerprint.
 * **Design:** guard + exhaustive switch over the parsed-body union (fail closed with 415).
 */
export function readIdempotentRequestBody(source: IdempotentRequestBodySource): IdempotentRequestBody {
	const mediaType: string = mediaTypeOf(source.contentType);
	if (mediaType.length > 0 && !JSON_MEDIA_TYPE.test(mediaType)) {
		throw new IdempotencyUnsupportedContentTypeError();
	}
	switch (source.body.kind) {
		case "absent":
			return { kind: "none" };
		case "json":
			return { kind: "json", value: source.body.value };
		case "not_json":
			throw new IdempotencyUnsupportedContentTypeError();
	}
}

/** Who, for which tenant, on which endpoint: the parts of a key's namespace. */
export interface IdempotencyScopeParts {
	/** The verified caller (`user:<id>`, `key:<apiKeyId>`); `undefined` for an anonymous request, which is refused. */
	readonly principal: string | undefined;
	/** The verified tenant the request acts for. */
	readonly tenant: string;
	readonly method: string;
	/** The route TEMPLATE (`/things/:id`), so one key never spans endpoints. */
	readonly route: string;
}

/**
 * The namespace a key lives in, so one caller can never replay another caller's response, nor its own from another
 * tenant. All parts must come from the server-verified request, never raw headers. A scope longer than `maxLength`
 * (the column) is hashed to fit.
 *
 * **How to use:** `const scope = buildIdempotencyScope({ principal, tenant, method, route }, SCOPE_COLUMN_LENGTH)`.
 * **Where to use:** the idempotency interceptor, from server-verified request facts.
 * **Design:** pure namespacing (no cross-caller or cross-tenant replay; bounded length).
 */
export function buildIdempotencyScope(parts: IdempotencyScopeParts, maxLength: number): string {
	if (parts.principal === undefined) {
		// An anonymous key namespace would let one client replay another client's response.
		throw new IdempotencyPrincipalRequiredError();
	}
	const scope = `http:${parts.principal}|${parts.tenant}|${parts.method.toUpperCase()} ${parts.route}`;
	if (scope.length <= maxLength) {
		return scope;
	}
	return `http:sha256:${createHash("sha256").update(scope).digest("hex")}`;
}
