import { describe, expect, it } from "vitest";

import type { CheckoutSession, GatewayCallback, GatewayPaymentUpdate, PaymentGatewayPort } from "../../payment-gateway.port";
import { CONTRACT_CHECKOUT, FakePaymentGateway, verifyGatewayContract } from "../index";

const SECRET = "fake-secret";

/** The fake's own contract subject: its signed callback, and the same callback without the signature header. */
const FAKE_SUBJECT = {
	gateway: (): PaymentGatewayPort => new FakePaymentGateway(SECRET),
	paidCallback: (gateway: PaymentGatewayPort, id: string): GatewayCallback =>
		gateway instanceof FakePaymentGateway ? gateway.signedCallback(id, "PAID") : { rawBody: Buffer.alloc(0), headers: {} },
	unsigned: (callback: GatewayCallback): GatewayCallback => ({ rawBody: callback.rawBody, headers: {} }),
};

/** A fake that breaks every rule of the contract, to prove each rule reports. */
class BrokenGateway extends FakePaymentGateway {
	public override createCheckout(): Promise<CheckoutSession> {
		return Promise.resolve({ providerPaymentId: "", checkoutUrl: "http://insecure.example.com" });
	}

	public override concernsPayment(): boolean {
		return false;
	}

	public override verifyCallback(): boolean {
		return true;
	}

	public override readCallback(): Promise<GatewayPaymentUpdate | null> {
		return Promise.resolve({ providerPaymentId: "other", paymentId: null, status: "PENDING", providerStatus: "x", amountMinor: 1 });
	}
}

describe("verifyGatewayContract", () => {
	it("finds nothing wrong with the fake gateway, on the shared checkout", async () => {
		expect(CONTRACT_CHECKOUT.amountMinor).toBe(1_000);
		await expect(verifyGatewayContract(FAKE_SUBJECT)).resolves.toStrictEqual([]);
	});

	it("names every rule an adapter breaks", async () => {
		const findings = await verifyGatewayContract({
			gateway: (): PaymentGatewayPort => new BrokenGateway(SECRET),
			paidCallback: (): GatewayCallback => ({ rawBody: Buffer.from("{}"), headers: {} }),
			unsigned: (callback: GatewayCallback): GatewayCallback => callback,
		});
		expect(findings).toStrictEqual([
			"createCheckout answered an empty providerPaymentId",
			"createCheckout answered a checkout URL that is not HTTPS: http://insecure.example.com",
			"concernsPayment answered false for a payment callback",
			"readCallback did not read a genuine paid callback as PAID (got PENDING)",
			"readCallback named another payment",
			"readCallback lost the amount",
			"verifyCallback accepted an unsigned callback",
			"readCallback read an unsigned callback",
		]);
	});

	it("reports a missing update and a refused genuine callback", async () => {
		const findings = await verifyGatewayContract({ ...FAKE_SUBJECT, paidCallback: (): GatewayCallback => ({ rawBody: Buffer.from("{}"), headers: {} }) });
		expect(findings).toStrictEqual([
			"verifyCallback refused a genuine callback",
			"readCallback did not read a genuine paid callback as PAID (got null)",
			"readCallback named another payment",
			"readCallback lost the amount",
		]);
	});
});
