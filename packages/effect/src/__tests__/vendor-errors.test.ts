import { describe, expect, it } from "vitest";

import {
	isRetryableVendorError,
	VendorRateLimitedError,
	VendorRejectedError,
	VendorResponseInvalidError,
	VendorServerError,
	VendorTimeoutError,
	VendorTransportError,
	type VendorCallError,
} from "../vendor-errors";

const CONTEXT = { vendor: "hitpay", operation: "createPaymentRequest" };

describe("vendor errors", () => {
	it.each<[string, VendorCallError, boolean]>([
		["a transport failure", new VendorTransportError({ ...CONTEXT, reason: "TransportError" }), true],
		["a timeout", new VendorTimeoutError({ ...CONTEXT, timeoutMs: 15_000 }), true],
		["a rate limit", new VendorRateLimitedError({ ...CONTEXT, retryAfterMs: null }), true],
		["a server error", new VendorServerError({ ...CONTEXT, status: 503 }), true],
		["a refusal", new VendorRejectedError({ ...CONTEXT, status: 422, reason: "amount too small" }), false],
		["an unreadable answer", new VendorResponseInvalidError({ ...CONTEXT, reason: "the answer is not JSON" }), false],
	])("%s is retryable: %s", (_kind, error, retryable) => {
		expect(isRetryableVendorError(error)).toBe(retryable);
	});

	it("carry their tag, the vendor and the operation", () => {
		const error = new VendorRejectedError({ ...CONTEXT, status: 401, reason: "bad key" });
		expect(error._tag).toBe("VendorRejectedError");
		expect(error).toMatchObject({ vendor: "hitpay", operation: "createPaymentRequest", status: 401, reason: "bad key" });
	});
});
