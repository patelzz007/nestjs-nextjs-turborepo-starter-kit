import type { VendorCallError } from "@kit/effect";

import type { GatewayName } from "./contracts/index";

/**
 * A gateway refused a call, answered something the adapter could not read, or does not know the payment. The
 * message never carries a secret; `reason` is the short technical cause for logs. `retryable` is true when the same
 * call may succeed later (rate limits, timeouts, an unreachable or failing gateway), so a caller can back off instead
 * of failing the payment.
 *
 * **How to use:** catch it by `instanceof PaymentGatewayError` and read `gateway`, `reason`, `retryable`.
 * **Where to use:** the product's translation into its own domain error, at the edge of its payments context.
 * **Design:** Inheritance — a plain `Error` subclass (the port is framework-free); Encapsulation — every field is
 * fixed at construction.
 */
export class PaymentGatewayError extends Error {
	public readonly gateway: GatewayName;
	public readonly reason: string;
	public readonly retryable: boolean;

	/**
	 * Builds the error from the gateway, the reason and whether a retry may help.
	 *
	 * **How to use:** `new PaymentGatewayError("CHIP", "no checkout_url")`; adapters over `@kit/effect` use
	 * {@link paymentGatewayErrorOf} instead.
	 * **Where to use:** gateway adapters and the fake.
	 * **Design:** SRP — stores what it is given.
	 */
	public constructor(gateway: GatewayName, reason: string, options: { readonly retryable?: boolean } = {}) {
		super(`The payment gateway (${gateway}) refused the request.`);
		this.name = "PaymentGatewayError";
		this.gateway = gateway;
		this.reason = reason;
		this.retryable = options.retryable ?? false;
	}
}

/**
 * The short reason a vendor error kind is logged with: the HTTP status for answers (`HTTP 422`, `HTTP 503`,
 * `HTTP 429`), the failure's kind otherwise. The same words the adapters used before they moved to Effect.
 *
 * **Design:** SRP — one projection per kind; the `switch` is exhaustive over the union, so a new kind fails to compile
 * here until it is named.
 */
function reasonOf(error: VendorCallError): string {
	switch (error._tag) {
		case "VendorRejectedError":
		case "VendorServerError":
			return `HTTP ${String(error.status)}`;
		case "VendorRateLimitedError":
			return "HTTP 429";
		case "VendorTimeoutError":
			return `no answer within ${String(error.timeoutMs)} ms`;
		case "VendorTransportError":
			return `unreachable (${error.reason})`;
		case "VendorResponseInvalidError":
			return "unexpected answer";
	}
}

/**
 * The mapping a gateway adapter's façade rejects with: a tagged vendor error becomes a {@link PaymentGatewayError}
 * naming the gateway, retryable exactly when the vendor error is (transport, timeout, rate limit, server error).
 *
 * **How to use:** `client.run((api) => api.getBill(id), paymentGatewayErrorOf("BILLPLZ"))`.
 * **Where to use:** the `PaymentGatewayPort` adapters of `@kit/billplz`, `@kit/chip` and `@kit/hitpay`.
 * **Design:** SRP — the one place a vendor error becomes the port's error (DRY across adapters); OCP — a new vendor
 * error kind is one `case` in {@link reasonOf}.
 *
 * @example
 * const toFailure = paymentGatewayErrorOf("HITPAY");
 * toFailure(new VendorRejectedError({ vendor: "hitpay", operation: "getPaymentRequest", status: 422, reason: "{}" })).reason; // "HTTP 422"
 */
export function paymentGatewayErrorOf(gateway: GatewayName): (error: VendorCallError) => PaymentGatewayError {
	return (error: VendorCallError): PaymentGatewayError =>
		new PaymentGatewayError(gateway, reasonOf(error), {
			retryable: error._tag !== "VendorRejectedError" && error._tag !== "VendorResponseInvalidError",
		});
}
