import { DomainError } from "@kit/core";
import { describe, expect, it } from "vitest";

import { toVendorCallFailure, VENDOR_CALL_FAILURE_CODES, VendorCallFailure } from "../vendor-call-failure";
import {
	VendorRateLimitedError,
	VendorRejectedError,
	VendorResponseInvalidError,
	VendorServerError,
	VendorTimeoutError,
	VendorTransportError,
	type VendorCallError,
} from "../vendor-errors";

const CONTEXT = { vendor: "resend", operation: "sendEmail" };

describe("toVendorCallFailure", () => {
	it.each<[VendorCallError, string, string, Record<string, string | number | null>]>([
		[new VendorTransportError({ ...CONTEXT, reason: "TransportError" }), "VENDOR_UNAVAILABLE", "resend could not be reached (sendEmail).", { reason: "TransportError" }],
		[new VendorServerError({ ...CONTEXT, status: 502 }), "VENDOR_UNAVAILABLE", "resend failed on its side (sendEmail).", { status: 502 }],
		[new VendorTimeoutError({ ...CONTEXT, timeoutMs: 15_000 }), "VENDOR_TIMEOUT", "resend did not answer in time (sendEmail).", { timeoutMs: 15_000 }],
		[
			new VendorRejectedError({ ...CONTEXT, status: 422, reason: "invalid to" }),
			"VENDOR_REJECTED",
			"resend refused the request (sendEmail).",
			{ status: 422, reason: "invalid to" },
		],
		[new VendorRateLimitedError({ ...CONTEXT, retryAfterMs: 2000 }), "VENDOR_RATE_LIMITED", "resend is rate-limiting this service (sendEmail).", { retryAfterMs: 2000 }],
		[new VendorRateLimitedError({ ...CONTEXT, retryAfterMs: null }), "VENDOR_RATE_LIMITED", "resend is rate-limiting this service (sendEmail).", { retryAfterMs: null }],
		[
			new VendorResponseInvalidError({ ...CONTEXT, reason: "id: Required" }),
			"VENDOR_RESPONSE_INVALID",
			"resend answered with something unreadable (sendEmail).",
			{ reason: "id: Required" },
		],
	])("maps %o to %s", (error, code, message, facts) => {
		const failure = toVendorCallFailure(error);
		expect(failure).toBeInstanceOf(VendorCallFailure);
		expect(failure).toBeInstanceOf(DomainError);
		expect(failure.code).toBe(code);
		expect(failure.message).toBe(message);
		expect(failure.details).toEqual({ vendor: "resend", operation: "sendEmail", kind: error._tag, ...facts });
		expect(failure.name).toBe("VendorCallFailure");
	});

	it("lists every code a failure can carry", () => {
		expect([...VENDOR_CALL_FAILURE_CODES].sort()).toEqual(["VENDOR_RATE_LIMITED", "VENDOR_REJECTED", "VENDOR_RESPONSE_INVALID", "VENDOR_TIMEOUT", "VENDOR_UNAVAILABLE"]);
	});
});
