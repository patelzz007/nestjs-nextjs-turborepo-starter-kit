import { hmacSha256HeaderSignature } from "@kit/signature";
import { describe, expect, it } from "vitest";

import { PaymentGatewayError } from "../../payment-gateway-error";
import { FAKE_SIGNATURE_SCHEME, FakePaymentGateway, fakeCallbackEnvelope } from "../index";

const SECRET = "fake-secret";

/** A body signed the way the fake gateway signs. */
function signed(body: object): { readonly rawBody: Buffer; readonly headers: Record<string, string> } {
	const rawBody = Buffer.from(JSON.stringify(body));
	return { rawBody, headers: { [FAKE_SIGNATURE_SCHEME.header]: hmacSha256HeaderSignature(FAKE_SIGNATURE_SCHEME, SECRET, rawBody) } };
}

describe("FakePaymentGateway", () => {
	it("refuses a correctly signed callback that is not a fake payment", async () => {
		await expect(new FakePaymentGateway(SECRET).readCallback(signed({ hello: "world" }))).resolves.toBeNull();
	});

	it("reports a payment it never opened as a gateway error", async () => {
		const provider = new FakePaymentGateway(SECRET);

		await expect(provider.fetchStatus("fake_missing")).rejects.toBeInstanceOf(PaymentGatewayError);
		await expect(provider.refund("fake_missing")).rejects.toBeInstanceOf(PaymentGatewayError);
	});

	it("reads a payment's status, refunds it, and identifies its callbacks by id and status", async () => {
		const provider = new FakePaymentGateway(SECRET);
		const { providerPaymentId } = await provider.createCheckout({
			paymentId: "pi-1",
			amountMinor: 500,
			currency: "MYR",
			description: "d",
			payerName: "n",
			payerEmail: "e@example.com",
			returnUrl: "https://app.example.com/return",
			callbackUrl: "https://api.example.com/callback",
		});
		await expect(provider.fetchStatus(providerPaymentId)).resolves.toMatchObject({ paymentId: "pi-1", status: "PENDING", amountMinor: 500 });
		await expect(provider.refund(providerPaymentId)).resolves.toStrictEqual({ kind: "refunded" });
		await expect(provider.fetchStatus(providerPaymentId)).resolves.toMatchObject({ status: "REFUNDED" });

		const callback = provider.signedCallback(providerPaymentId, "PAID");
		expect(provider.verifyCallback(callback)).toBe(true);
		expect(provider.callbackEnvelope(callback)).toStrictEqual({ deliveryId: "fake_pi-1:PAID", eventType: "PAID" });
		expect(fakeCallbackEnvelope({ rawBody: Buffer.from("not json"), headers: {} })).toStrictEqual({ deliveryId: null, eventType: null });
	});
});
