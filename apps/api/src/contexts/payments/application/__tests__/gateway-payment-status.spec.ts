import { GatewayPaymentStatusSchema } from "@kit/payment-gateway/contracts";
import { PaymentStatusSchema } from "@workspace/shared";
import { describe, expect, it } from "vitest";

import { paymentStatusOf } from "../services/gateway-payment-status";

describe("paymentStatusOf", () => {
	it("maps every status of the gateway package onto the platform's payment status of the same meaning", () => {
		expect(GatewayPaymentStatusSchema.options.map(paymentStatusOf)).toStrictEqual(["PENDING", "PAID", "FAILED", "CANCELLED", "REFUNDED"]);
	});

	it("covers every platform status, so no payment state is unreachable from a gateway", () => {
		expect(new Set(GatewayPaymentStatusSchema.options.map(paymentStatusOf))).toStrictEqual(new Set(PaymentStatusSchema.options));
	});
});
