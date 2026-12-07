import { Data } from "effect";

/**
 * Which vendor call failed: the vendor's name (`hitpay`, `resend`, …) and the operation (`createPaymentRequest`).
 * Every vendor error carries it, so a log line or a mapped `DomainError` says exactly what failed.
 */
export interface VendorCallContext {
	readonly vendor: string;
	readonly operation: string;
}

/**
 * The request never got an answer: DNS, connection refused, reset, TLS, an invalid URL or a body that could not be
 * encoded. Retryable (the same call may succeed a moment later).
 *
 * **How to use:** produced by {@link sendJson}; match it with `Effect.catchTag("VendorTransportError", …)`.
 * **Where to use:** inside Effect kits only; façades turn it into a `VendorCallFailure` (`VENDOR_UNAVAILABLE`).
 * **Design:** Encapsulation — one immutable value per failure kind, discriminated by `_tag`; OCP — a new kind is a
 * new class, existing matches keep compiling.
 */
export class VendorTransportError extends Data.TaggedError("VendorTransportError")<
	VendorCallContext & {
		/** The transport's own message (never a secret: request bodies and headers are not included). */
		readonly reason: string;
	}
> {}

/**
 * The vendor did not answer within the call's time limit. Retryable.
 *
 * **How to use:** produced by `withVendorPolicy` when an attempt outlives `timeoutMs`; match it with
 * `Effect.catchTag("VendorTimeoutError", …)`.
 * **Where to use:** inside Effect kits only; façades turn it into a `VendorCallFailure` (`VENDOR_TIMEOUT`).
 * **Design:** Encapsulation — an immutable value discriminated by `_tag`; OCP — one class per failure kind, so
 * adding a kind never edits this one.
 */
export class VendorTimeoutError extends Data.TaggedError("VendorTimeoutError")<
	VendorCallContext & {
		/** The limit that was exceeded, in milliseconds. */
		readonly timeoutMs: number;
	}
> {}

/**
 * The vendor refused the request (HTTP 4xx other than 429): bad input, bad credentials, an unknown id. Not
 * retryable: the same request fails the same way.
 *
 * **How to use:** produced by `sendJson` / `sendWithoutBody` for a 4xx answer; match it with
 * `Effect.catchTag("VendorRejectedError", …)` to translate a vendor's refusal into a domain outcome.
 * **Where to use:** inside Effect kits only; façades turn it into a `VendorCallFailure` (`VENDOR_REJECTED`).
 * **Design:** Encapsulation — an immutable value discriminated by `_tag`; OCP — one class per failure kind.
 */
export class VendorRejectedError extends Data.TaggedError("VendorRejectedError")<
	VendorCallContext & {
		readonly status: number;
		/** The start of the vendor's answer, for logs (bounded by `MAX_REASON_LENGTH`). */
		readonly reason: string;
	}
> {}

/**
 * The vendor rate-limited the caller (HTTP 429). Retryable after `retryAfterMs` when the vendor said so.
 *
 * **How to use:** produced by `sendJson` / `sendWithoutBody` for a 429 answer; read `retryAfterMs` to back off.
 * **Where to use:** inside Effect kits only; façades turn it into a `VendorCallFailure` (`VENDOR_RATE_LIMITED`).
 * **Design:** Encapsulation — an immutable value discriminated by `_tag`; OCP — one class per failure kind.
 */
export class VendorRateLimitedError extends Data.TaggedError("VendorRateLimitedError")<
	VendorCallContext & {
		/** The vendor's `Retry-After`, in milliseconds, or null when it gave none (or an unreadable one). */
		readonly retryAfterMs: number | null;
	}
> {}

/**
 * The vendor failed on its side (HTTP 5xx). Retryable.
 *
 * **How to use:** produced by `sendJson` / `sendWithoutBody` for a 5xx answer; `withVendorPolicy` retries it.
 * **Where to use:** inside Effect kits only; façades turn it into a `VendorCallFailure` (`VENDOR_UNAVAILABLE`).
 * **Design:** Encapsulation — an immutable value discriminated by `_tag`; OCP — one class per failure kind.
 */
export class VendorServerError extends Data.TaggedError("VendorServerError")<
	VendorCallContext & {
		readonly status: number;
	}
> {}

/**
 * The vendor answered with something the kit cannot read: not JSON, or JSON that fails the operation's Zod schema.
 * Not retryable: it signals a changed or misdocumented API, which a retry does not fix.
 *
 * **How to use:** produced by `sendJson` when the body is not JSON or fails the schema; `reason` names the issues.
 * **Where to use:** inside Effect kits only; façades turn it into a `VendorCallFailure` (`VENDOR_RESPONSE_INVALID`).
 * **Design:** Encapsulation — an immutable value discriminated by `_tag`; OCP — one class per failure kind.
 */
export class VendorResponseInvalidError extends Data.TaggedError("VendorResponseInvalidError")<
	VendorCallContext & {
		/** What was wrong (the Zod issue paths and messages, or "not JSON"). */
		readonly reason: string;
	}
> {}

/** Every way a vendor call can fail, as one union an Effect kit's error channel carries. */
export type VendorCallError = VendorTransportError | VendorTimeoutError | VendorRejectedError | VendorRateLimitedError | VendorServerError | VendorResponseInvalidError;

/** The kinds a retry can fix: the vendor may answer next time. */
const RETRYABLE_TAGS: ReadonlySet<VendorCallError["_tag"]> = new Set<VendorCallError["_tag"]>([
	"VendorTransportError",
	"VendorTimeoutError",
	"VendorRateLimitedError",
	"VendorServerError",
]);

/**
 * Whether a retry can help: transport failures, timeouts, rate limits and server errors yes; refusals and
 * unreadable answers no.
 *
 * **How to use:** pass it as the `while` predicate of a retry (as {@link withVendorPolicy} does).
 * **Where to use:** retry policies; never to decide what the caller sees (that is the façade's mapping).
 * **Design:** SRP — one question, answered from one table; OCP — a new retryable kind is one set entry.
 *
 * @example
 * Effect.retry(call, { times: 2, while: isRetryableVendorError });
 */
export function isRetryableVendorError(error: VendorCallError): boolean {
	return RETRYABLE_TAGS.has(error._tag);
}
