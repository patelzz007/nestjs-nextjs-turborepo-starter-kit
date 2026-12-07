// ============================================
// response-contract.ts - the ONE place a response body is validated
// ============================================
// Every successful API response is parsed with the envelope schema of its
// contract leaf before any caller sees it — a product's request transport, its
// token refresh and its server-side prefetch all call `parseResponseText`. A
// body that does not match is NOT passed on as "probably fine": it becomes a
// typed `ApiResponseContractError`, which callers can branch on (it is an
// API/client version drift or an API bug, never a user error).
//
// Design: SRP — validation of a response body and nothing else; OCP — any zod
// schema is accepted, so new endpoints need no change here; the error is a
// typed value object (Encapsulation — it never carries the body itself).

import type { DataValue } from "@kit/core/contracts";
import type { ZodType, z } from "zod";

/** At most this many issues are kept on the error (enough to diagnose, bounded for logs). */
export const MAX_RESPONSE_CONTRACT_ISSUES = 10;

/** One mismatch between a response body and its contract. */
export interface ApiResponseContractIssue {
	/** Dotted path inside the envelope (`data.items.0.price`), or `root`. */
	readonly path: string;
	readonly message: string;
}

/** Where the mismatching response came from. */
export interface ResponseContractSource {
	readonly method: string;
	readonly url: string;
	readonly status: number;
}

/**
 * A 2xx response whose body does not match the endpoint's shared response
 * contract. Carries the request it belongs to and the (bounded) issue list;
 * never the body itself, which may contain personal data.
 *
 * **How to use:** `if (error instanceof ApiResponseContractError) report(error.issues);` — thrown by
 * {@link parseResponseText} / {@link parseResponseContract}; construct it yourself only when a body fails a check of
 * your own before it reaches them.
 * **Where to use:** error handling that must tell "the API answered something unexpected" (drift, a bug) from "the API
 * is unreachable" or "the request was refused".
 * **Design:** Liskov — a real `Error` subclass, usable wherever an `Error` is; Encapsulation — read-only fields.
 */
export class ApiResponseContractError extends Error {
	public readonly method: string;
	public readonly url: string;
	public readonly status: number;
	public readonly issues: readonly ApiResponseContractIssue[];

	/**
	 * The error for `source`'s response, with its message summarising `issues` (paths and messages only).
	 *
	 * **How to use:** `new ApiResponseContractError({ method, url, status }, [{ path: "root", message }])`.
	 * **Where to use:** inside a parser that found the mismatch.
	 * **Design:** SRP — builds the message once, from the issues, never from the body.
	 */
	public constructor(source: ResponseContractSource, issues: readonly ApiResponseContractIssue[]) {
		const summary: string = issues.map((issue: ApiResponseContractIssue): string => `${issue.path}: ${issue.message}`).join("; ");
		super(`Response of ${source.method} ${source.url} (HTTP ${String(source.status)}) does not match its contract — ${summary}`);
		this.name = "ApiResponseContractError";
		this.method = source.method;
		this.url = source.url;
		this.status = source.status;
		this.issues = issues;
	}
}

/**
 * One zod issue as the error's issue: a dotted path (`root` for the body itself) and the message.
 *
 * **Design:** SRP — the single mapping from zod's issue shape to this package's, so the public error never exposes
 * zod's types.
 */
function toIssue(issue: z.core.$ZodIssue): ApiResponseContractIssue {
	return {
		path: issue.path.length === 0 ? "root" : issue.path.map((segment: PropertyKey): string => String(segment)).join("."),
		message: issue.message,
	};
}

/**
 * Parse a response body with its contract envelope schema. Returns the PARSED
 * value (unknown keys stripped, so additive API fields never break an older
 * client); throws {@link ApiResponseContractError} on a mismatch.
 *
 * **How to use:** `const envelope = parseResponseContract(leaf.response.envelope, body, { method, url, status });`.
 * **Where to use:** when the body is already parsed JSON (a cached value, a server-sent event payload); for raw
 * response text use {@link parseResponseText}.
 * **Design:** SRP — validate and unwrap; DRY — shares the unwrapping with {@link parseResponseText}.
 */
export function parseResponseContract<T>(schema: ZodType<T>, body: DataValue, source: ResponseContractSource): T {
	return unwrapContractResult(schema.safeParse(body), source);
}

/**
 * Parse a raw 2xx response body (its text) with its contract envelope schema —
 * the transport's single entry point. The JSON text goes straight into the
 * contract schema (one validation pass, no intermediate "it is JSON" cast). An
 * empty body is `null`; a body that is not JSON at all breaks the contract
 * like a mismatching one, so it becomes the same typed
 * {@link ApiResponseContractError} — never a transport failure, which callers
 * read as "the API is unreachable".
 *
 * **How to use:** `const envelope = parseResponseText(leaf.response.envelope, await response.text(), { method, url,
 * status: response.status });`.
 * **Where to use:** every 2xx response a client reads — the request pipeline, a token refresh, a server prefetch.
 * **Design:** SRP — one entry point for raw bodies; DRY — shares the unwrapping with {@link parseResponseContract}.
 */
export function parseResponseText<T>(schema: ZodType<T>, text: string, source: ResponseContractSource): T {
	return unwrapContractResult(safeParseJsonText(schema, text, source), source);
}

/**
 * The schema's verdict on `text` read as JSON (empty text is `null`); text that is not JSON throws the contract error.
 *
 * **Design:** SRP — the JSON step only, so "not JSON" and "wrong shape" end in the same typed error.
 */
function safeParseJsonText<T>(schema: ZodType<T>, text: string, source: ResponseContractSource): z.ZodSafeParseResult<T> {
	try {
		return schema.safeParse(text.length === 0 ? null : JSON.parse(text));
	} catch {
		throw new ApiResponseContractError(source, [{ path: "root", message: "Response body is not valid JSON" }]);
	}
}

/**
 * The parsed value, or the contract error carrying at most {@link MAX_RESPONSE_CONTRACT_ISSUES} issues.
 *
 * **Design:** SRP — the one place a failed parse becomes the typed error (DRY for both public parsers).
 */
function unwrapContractResult<T>(result: z.ZodSafeParseResult<T>, source: ResponseContractSource): T {
	if (result.success) {
		return result.data;
	}
	throw new ApiResponseContractError(source, result.error.issues.slice(0, MAX_RESPONSE_CONTRACT_ISSUES).map(toIssue));
}
