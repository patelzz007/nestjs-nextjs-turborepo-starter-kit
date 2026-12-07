import { DomainError } from "@kit/core";

import type { VendorCallError } from "./vendor-errors";

/** The codes a failed vendor call carries once it leaves a façade. A product maps each to an HTTP status once. */
export type VendorCallFailureCode = "VENDOR_UNAVAILABLE" | "VENDOR_TIMEOUT" | "VENDOR_REJECTED" | "VENDOR_RATE_LIMITED" | "VENDOR_RESPONSE_INVALID";

/** Every {@link VendorCallFailureCode}, for a product's exhaustiveness checks and code catalogues. */
export const VENDOR_CALL_FAILURE_CODES: readonly VendorCallFailureCode[] = [
	"VENDOR_UNAVAILABLE",
	"VENDOR_TIMEOUT",
	"VENDOR_REJECTED",
	"VENDOR_RATE_LIMITED",
	"VENDOR_RESPONSE_INVALID",
];

/** The code and the message each vendor error kind becomes. */
const FAILURE_BY_TAG: Readonly<Record<VendorCallError["_tag"], { readonly code: VendorCallFailureCode; readonly message: string }>> = {
	VendorTransportError: { code: "VENDOR_UNAVAILABLE", message: "could not be reached" },
	VendorServerError: { code: "VENDOR_UNAVAILABLE", message: "failed on its side" },
	VendorTimeoutError: { code: "VENDOR_TIMEOUT", message: "did not answer in time" },
	VendorRejectedError: { code: "VENDOR_REJECTED", message: "refused the request" },
	VendorRateLimitedError: { code: "VENDOR_RATE_LIMITED", message: "is rate-limiting this service" },
	VendorResponseInvalidError: { code: "VENDOR_RESPONSE_INVALID", message: "answered with something unreadable" },
};

/**
 * A vendor call that failed, as the Promise world sees it: a `DomainError` (so a Nest app's existing error mapping
 * answers it) with a stable code and primitive details (vendor, operation, and the kind's own facts). The message
 * names the vendor and the operation, never a secret or a request body.
 *
 * **How to use:** build it with {@link toVendorCallFailure}; catch it by `instanceof VendorCallFailure` or by `code`.
 * **Where to use:** façades reject with it; Effect code never sees it (it keeps the tagged errors).
 * **Design:** Inheritance — extends `@kit/core`'s `DomainError`, so LSP holds: anywhere a `DomainError` is handled,
 * this is handled; Encapsulation — the code is fixed at construction.
 *
 * @example
 * try { await hitpay.createPaymentRequest(input); } catch (error) { if (error instanceof VendorCallFailure) … }
 */
export class VendorCallFailure extends DomainError {
	public readonly code: VendorCallFailureCode;

	/**
	 * Builds the failure from a code, a message and primitive details.
	 *
	 * **How to use:** prefer {@link toVendorCallFailure}, which derives every argument from a tagged error; call the
	 * constructor directly only to build an expected value in a test.
	 * **Where to use:** façade edges and tests; never inside an Effect program.
	 * **Design:** SRP — stores what it is given; the mapping lives in one function.
	 */
	public constructor(code: VendorCallFailureCode, message: string, details: DomainError["details"]) {
		super(message, details);
		this.code = code;
	}
}

/**
 * The primitive facts of one vendor error, for the failure's details (only primitives reach an error envelope).
 *
 * **Design:** SRP — one projection per error kind; the `switch` is exhaustive over the union, so a new kind fails to
 * compile here until it is handled.
 */
function detailsOf(error: VendorCallError): DomainError["details"] {
	const base = { vendor: error.vendor, operation: error.operation, kind: error._tag };
	switch (error._tag) {
		case "VendorTransportError":
		case "VendorResponseInvalidError":
			return { ...base, reason: error.reason };
		case "VendorTimeoutError":
			return { ...base, timeoutMs: error.timeoutMs };
		case "VendorRejectedError":
			return { ...base, status: error.status, reason: error.reason };
		case "VendorRateLimitedError":
			return { ...base, retryAfterMs: error.retryAfterMs };
		case "VendorServerError":
			return { ...base, status: error.status };
	}
}

/**
 * Turns a tagged vendor error into the {@link VendorCallFailure} a façade rejects with.
 *
 * **How to use:** `Effect.mapError(toVendorCallFailure)` at the very edge, or pass it to {@link runFacade}.
 * **Where to use:** the boundary between an Effect kit and its Promise façade; nowhere inside Effect programs.
 * **Design:** SRP — the one place a vendor error kind becomes a code; OCP — a new kind is a new table row and a new
 * `case` (the compiler's exhaustiveness check finds a missing one).
 *
 * @example
 * const failure = toVendorCallFailure(new VendorTimeoutError({ vendor: "hitpay", operation: "refund", timeoutMs: 15000 }));
 * failure.code; // "VENDOR_TIMEOUT"
 */
export function toVendorCallFailure(error: VendorCallError): VendorCallFailure {
	const { code, message } = FAILURE_BY_TAG[error._tag];
	return new VendorCallFailure(code, `${error.vendor} ${message} (${error.operation}).`, detailsOf(error));
}
