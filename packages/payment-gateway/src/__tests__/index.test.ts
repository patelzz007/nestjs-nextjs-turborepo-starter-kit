import { VendorRateLimitedError, VendorRejectedError, VendorResponseInvalidError, VendorServerError, VendorTimeoutError, VendorTransportError } from "@kit/effect";
import { describe, expect, it } from "vitest";

import { DELIVERY_ID_SEPARATOR, decimalToMinor, derivedDeliveryId, minorToDecimal, NO_ENVELOPE, parseJsonBody, PaymentGatewayError, paymentGatewayErrorOf } from "../index";

describe("the money helpers (integer arithmetic only)", () => {
	it.each([
		[0, "0.00"],
		[1, "0.01"],
		[30, "0.30"],
		[100, "1.00"],
		[59_900, "599.00"],
		[99_999_999_999, "999999999.99"],
		[Number.MAX_SAFE_INTEGER, "90071992547409.91"],
	])("writes %i minor units as %s", (minor, decimal) => {
		expect(minorToDecimal(minor)).toBe(decimal);
		expect(decimalToMinor(decimal)).toBe(minor);
	});

	it("refuses a fractional, negative or unsafe amount in minor units", () => {
		expect(() => minorToDecimal(1.5)).toThrow(RangeError);
		expect(() => minorToDecimal(-1)).toThrow(RangeError);
		expect(() => minorToDecimal(Number.MAX_SAFE_INTEGER + 1)).toThrow(RangeError);
	});

	it("reads whole and one-digit amounts, trims spaces, and refuses anything else", () => {
		expect(decimalToMinor("599")).toBe(59_900);
		expect(decimalToMinor("5.9")).toBe(590);
		expect(decimalToMinor(" 7.65 ")).toBe(765);
		expect(["1.005", "-1.00", "1e3", "abc", "", "1.", ".5"].map(decimalToMinor)).toStrictEqual([null, null, null, null, null, null, null]);
		expect(decimalToMinor("90071992547409.92")).toBeNull();
	});
});

describe("derivedDeliveryId", () => {
	it("joins the signed parts, keeps a missing optional part as an empty segment, and refuses a missing required one", () => {
		expect(DELIVERY_ID_SEPARATOR).toBe(":");
		expect(derivedDeliveryId(["a", "b"], ["c"])).toBe("a:b:c");
		expect(derivedDeliveryId(["a"], [undefined])).toBe("a:");
		expect(derivedDeliveryId(["a"])).toBe("a");
		expect(derivedDeliveryId(["a", undefined])).toBeNull();
		expect(derivedDeliveryId(["a", "  "])).toBeNull();
		expect(NO_ENVELOPE).toStrictEqual({ deliveryId: null, eventType: null });
	});
});

describe("PaymentGatewayError", () => {
	it("names the gateway and the reason, and is not retryable unless said so", () => {
		const error = new PaymentGatewayError("CHIP", "HTTP 500");
		expect(error).toBeInstanceOf(Error);
		expect({ name: error.name, message: error.message, gateway: error.gateway, reason: error.reason, retryable: error.retryable }).toStrictEqual({
			name: "PaymentGatewayError",
			message: "The payment gateway (CHIP) refused the request.",
			gateway: "CHIP",
			reason: "HTTP 500",
			retryable: false,
		});
		expect(new PaymentGatewayError("HITPAY", "HTTP 429", { retryable: true }).retryable).toBe(true);
	});
});

describe("paymentGatewayErrorOf", () => {
	const context = { vendor: "hitpay", operation: "getPaymentRequest" };
	const toFailure = paymentGatewayErrorOf("HITPAY");

	it("names the HTTP status of an answer and keeps a refusal or an unreadable answer final", () => {
		expect(toFailure(new VendorRejectedError({ ...context, status: 422, reason: "{}" }))).toMatchObject({ gateway: "HITPAY", reason: "HTTP 422", retryable: false });
		expect(toFailure(new VendorResponseInvalidError({ ...context, reason: "id: required" }))).toMatchObject({ reason: "unexpected answer", retryable: false });
	});

	it("marks every failure a retry can fix as retryable", () => {
		expect(
			[
				new VendorServerError({ ...context, status: 503 }),
				new VendorRateLimitedError({ ...context, retryAfterMs: null }),
				new VendorTimeoutError({ ...context, timeoutMs: 15_000 }),
				new VendorTransportError({ ...context, reason: "TransportError" }),
			].map((error) => ({ reason: toFailure(error).reason, retryable: toFailure(error).retryable })),
		).toStrictEqual([
			{ reason: "HTTP 503", retryable: true },
			{ reason: "HTTP 429", retryable: true },
			{ reason: "no answer within 15000 ms", retryable: true },
			{ reason: "unreachable (TransportError)", retryable: true },
		]);
	});
});

describe("parseJsonBody", () => {
	it("reads JSON, and answers null for non-JSON or a number JSON can't hold", () => {
		expect(parseJsonBody('{"a":1}')).toStrictEqual({ a: 1 });
		expect(parseJsonBody("<html>")).toBeNull();
		expect(parseJsonBody("1e400")).toBeNull();
	});
});
