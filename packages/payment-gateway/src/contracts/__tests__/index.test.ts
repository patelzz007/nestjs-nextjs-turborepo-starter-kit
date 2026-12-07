import { describe, expect, it } from "vitest";

import { GatewayCurrencySchema, GatewayNameSchema, GatewayPaymentStatusSchema } from "../index";

describe("the gateway contracts", () => {
	it("name every status a gateway's news is mapped onto", () => {
		expect(GatewayPaymentStatusSchema.options).toStrictEqual(["PENDING", "PAID", "FAILED", "CANCELLED", "REFUNDED"]);
		expect(GatewayPaymentStatusSchema.safeParse("SETTLED").success).toBe(false);
	});

	it("name the currencies and gateways the package covers", () => {
		expect(GatewayCurrencySchema.options).toStrictEqual(["MYR"]);
		expect(GatewayNameSchema.options).toStrictEqual(["BILLPLZ", "CHIP", "HITPAY", "FAKE"]);
	});
});
