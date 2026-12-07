import { generateKeyPairSync } from "node:crypto";

import type { CheckoutRequest, GatewayPaymentUpdate, ProviderHttp } from "@kit/payment-gateway";
import { FakePaymentGateway } from "@kit/payment-gateway/testing";
import { HITPAY_EVENT_OBJECT_HEADER, HITPAY_EVENT_TYPE_HEADER, HITPAY_SIGNATURE_SCHEME } from "@kit/hitpay";
import { hmacSha256HeaderSignature } from "@kit/signature";
import { describe, expect, it } from "vitest";

import { PaymentProviderError } from "../../../domain/errors/payments.errors";
import { DomainErrorPaymentGateway } from "../domain-error-gateway";
import { ConfiguredPaymentProviders } from "../payment-providers.registry";

/** A gateway whose status read fails with something that is not a gateway error (a bug, not a refusal). */
class BrokenFake extends FakePaymentGateway {
	public override fetchStatus(): Promise<GatewayPaymentUpdate> {
		return Promise.reject(new RangeError("bug"));
	}
}

const { publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const BILLPLZ = { apiKey: "key", collectionId: "col_1", xSignatureKey: "x-signature-key", sandbox: true };
const CHIP = { secretKey: "secret", brandId: "brand-1", publicKeyPem: publicKey.export({ type: "spki", format: "pem" }) };
const HITPAY = { apiKey: "hitpay-key", salt: "hitpay-salt", sandbox: true };
const NONE = { billplz: null, chip: null, hitpay: null, fakeSecret: null };

/** A gateway that answers every call with `status` and `body`. */
function answering(status: number, body: string): ProviderHttp {
	return () => Promise.resolve({ status, text: body });
}

const REFUSING = answering(422, "{}");
const CHECKOUT: CheckoutRequest = {
	paymentId: "pi-1",
	amountMinor: 1_000,
	currency: "MYR",
	description: "d",
	payerName: "n",
	payerEmail: "e@example.com",
	returnUrl: "https://app.example.com/return",
	callbackUrl: "https://api.example.com/callback",
};

describe("ConfiguredPaymentProviders", () => {
	it("builds only the gateways that are configured, and names them in a stable order", () => {
		const none = new ConfiguredPaymentProviders(NONE, REFUSING);
		expect(none.configured()).toStrictEqual([]);
		expect(none.get("BILLPLZ")).toBeNull();

		const all = new ConfiguredPaymentProviders({ billplz: BILLPLZ, chip: CHIP, hitpay: HITPAY, fakeSecret: "fake-secret" }, REFUSING);
		expect(all.configured()).toStrictEqual(["BILLPLZ", "CHIP", "HITPAY", "FAKE"]);
		expect(all.get("CHIP")?.name).toBe("CHIP");
		expect(all.get("HITPAY")?.name).toBe("HITPAY");

		const chipOnly = new ConfiguredPaymentProviders({ ...NONE, chip: CHIP }, REFUSING);
		expect(chipOnly.configured()).toStrictEqual(["CHIP"]);
		expect(chipOnly.get("FAKE")).toBeNull();
	});

	it("releases every built gateway's connection pool on shutdown", async () => {
		const all = new ConfiguredPaymentProviders({ billplz: BILLPLZ, chip: CHIP, hitpay: HITPAY, fakeSecret: "fake-secret" }, REFUSING);
		await expect(all.onModuleDestroy()).resolves.toBeUndefined();
		await expect(new ConfiguredPaymentProviders(NONE).onModuleDestroy()).resolves.toBeUndefined();
	});

	it("hands out the callback verifier of a configured gateway only", () => {
		const chipOnly = new ConfiguredPaymentProviders({ ...NONE, chip: CHIP }, REFUSING);

		expect(chipOnly.callbackVerifier("CHIP")).not.toBeNull();
		expect(chipOnly.callbackVerifier("BILLPLZ")).toBeNull();
	});

	it("turns a gateway's refusal into the platform's PaymentProviderError, on every call that reaches the gateway", async () => {
		const gateway = new ConfiguredPaymentProviders({ ...NONE, hitpay: HITPAY }, REFUSING).get("HITPAY");

		await expect(gateway?.createCheckout(CHECKOUT)).rejects.toBeInstanceOf(PaymentProviderError);
		await expect(gateway?.fetchStatus("pr_1")).rejects.toMatchObject({ details: { provider: "HITPAY", reason: "HTTP 422" } });
		await expect(gateway?.refund("pr_1", 100)).rejects.toBeInstanceOf(PaymentProviderError);
	});

	it("reports an unreachable gateway as a retryable provider error, passes anything else through unchanged, and verifies, reads and identifies callbacks through the adapter", async () => {
		// Since the gateways moved to their Effect kits (8-5), a dropped connection is retried and then reported as the
		// gateway being unreachable, instead of a raw `TypeError` escaping as a 500.
		const broken: ProviderHttp = () => Promise.reject(new TypeError("fetch failed"));
		const fake = new ConfiguredPaymentProviders({ ...NONE, fakeSecret: "fake-secret" }, broken).get("FAKE");
		await expect(new ConfiguredPaymentProviders({ ...NONE, billplz: BILLPLZ }, broken).get("BILLPLZ")?.fetchStatus("bill_1")).rejects.toMatchObject({
			details: { provider: "BILLPLZ", reason: "unreachable (TransportError)" },
		});
		await expect(new DomainErrorPaymentGateway(new BrokenFake("fake-secret")).fetchStatus("x")).rejects.toBeInstanceOf(RangeError);

		const session = await fake?.createCheckout(CHECKOUT);
		const unsigned = { rawBody: Buffer.from(JSON.stringify({ id: session?.providerPaymentId, status: "PAID" })), headers: {} };
		expect(fake?.verifyCallback(unsigned)).toBe(false);
		await expect(fake?.readCallback(unsigned)).resolves.toBeNull();
		expect(fake?.callbackEnvelope(unsigned)).toStrictEqual({ deliveryId: "fake_pi-1:PAID", eventType: "PAID" });
		expect(fake?.concernsPayment(unsigned)).toBe(true);
	});

	it("translates a gateway refusal met while reading a callback (a HitPay charge reads its payment request)", async () => {
		const refusing: ProviderHttp = () => Promise.resolve({ status: 503, text: "" });
		const hitpay = new ConfiguredPaymentProviders({ ...NONE, hitpay: HITPAY }, refusing).get("HITPAY");
		const rawBody = Buffer.from(JSON.stringify({ id: "charge-1", status: "refunded", payment_request_id: "pr-1" }));
		const charge = {
			rawBody,
			headers: {
				[HITPAY_SIGNATURE_SCHEME.header]: hmacSha256HeaderSignature(HITPAY_SIGNATURE_SCHEME, HITPAY.salt, rawBody),
				[HITPAY_EVENT_OBJECT_HEADER]: "charge",
				[HITPAY_EVENT_TYPE_HEADER]: "updated",
			},
		};

		await expect(hitpay?.readCallback(charge)).rejects.toBeInstanceOf(PaymentProviderError);
	});
});
