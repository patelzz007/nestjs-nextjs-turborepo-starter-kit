import { generateKeyPairSync, sign } from "node:crypto";

import { jsonAnswer, scriptedHttpClient, type ScriptedAnswer } from "@kit/effect/testing";
import { parseJsonBody, PaymentGatewayError, type CheckoutRequest, type GatewayCallback, type PaymentGatewayPort } from "@kit/payment-gateway";
import { verifyGatewayContract } from "@kit/payment-gateway/testing";
import { describe, expect, it } from "vitest";

import { CHIP_COLLECT_BASE_URL, ChipPaymentGateway, chipCallbackEnvelope, chipStatusOf } from "../index";

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const OTHER = generateKeyPairSync("rsa", { modulusLength: 2048 });
const SETTINGS = { secretKey: "secret", brandId: "brand-1", publicKeyPem: publicKey.export({ type: "spki", format: "pem" }), retry: { attempts: 0, baseDelayMs: 1 } };
const CHECKOUT: CheckoutRequest = {
	paymentId: "pi-1",
	amountMinor: 2_500,
	currency: "MYR",
	description: "Order 7",
	payerName: "Wei Ling",
	payerEmail: "weiling@example.com",
	returnUrl: "https://app.example.com/pay/return",
	callbackUrl: "https://api.example.com/v1/payments/callbacks/chip",
};
const PURCHASE = { id: "pur_1", status: "created", reference: "pi-1", checkout_url: "https://gate.chip-in.asia/p/pur_1/", purchase: { total: 2_500 } };

/** A callback as CHIP sends it: the raw JSON body and its base64 RSA-SHA256 signature. */
function signedCallback(body: object, key = privateKey): GatewayCallback {
	const rawBody = Buffer.from(JSON.stringify(body));
	return { rawBody, headers: { "x-signature": sign("sha256", rawBody, key).toString("base64") } };
}

/** A gateway over a scripted CHIP, and what it was sent. */
function scripted(answers: readonly ScriptedAnswer[]): { readonly gateway: ChipPaymentGateway; readonly requests: ReturnType<typeof scriptedHttpClient>["requests"] } {
	const script = scriptedHttpClient(answers);
	return { gateway: new ChipPaymentGateway(SETTINGS, script.layer), requests: script.requests };
}

describe("ChipPaymentGateway", () => {
	it("keeps the payment adapter contract", async () => {
		const findings = await verifyGatewayContract({
			gateway: (): PaymentGatewayPort => scripted([jsonAnswer(PURCHASE, 201)]).gateway,
			paidCallback: (_gateway, id): GatewayCallback => signedCallback({ id, status: "paid", reference: "pi-1", purchase: { total: 1_000 } }),
			unsigned: (callback): GatewayCallback => ({ rawBody: callback.rawBody, headers: {} }),
		});
		expect(findings).toStrictEqual([]);
	});

	it("creates a purchase with Bearer auth, the brand, the amount in sen and the payment id as reference", async () => {
		const { gateway, requests } = scripted([jsonAnswer(PURCHASE, 201)]);
		await expect(gateway.createCheckout(CHECKOUT)).resolves.toStrictEqual({ providerPaymentId: "pur_1", checkoutUrl: PURCHASE.checkout_url });
		const [call] = requests;
		expect(call?.url).toBe(`${CHIP_COLLECT_BASE_URL}/purchases/`);
		expect(call?.headers.authorization).toBe("Bearer secret");
		expect(parseJsonBody(call?.body ?? "")).toStrictEqual({
			brand_id: "brand-1",
			reference: "pi-1",
			client: { email: "weiling@example.com", full_name: "Wei Ling" },
			purchase: { currency: "MYR", products: [{ name: "Order 7", price: 2_500 }] },
			success_redirect: CHECKOUT.returnUrl,
			failure_redirect: CHECKOUT.returnUrl,
			cancel_redirect: CHECKOUT.returnUrl,
			success_callback: CHECKOUT.callbackUrl,
		});
		await gateway.dispose();
	});

	it("maps every purchase status", () => {
		const cases: Record<string, string> = {
			paid: "PAID",
			cleared: "PAID",
			settled: "PAID",
			pending_refund: "PAID",
			error: "FAILED",
			blocked: "FAILED",
			cancelled: "CANCELLED",
			expired: "CANCELLED",
			released: "CANCELLED",
			refunded: "REFUNDED",
			chargeback: "REFUNDED",
			created: "PENDING",
			viewed: "PENDING",
			overdue: "PENDING",
			hold: "PENDING",
		};
		expect(Object.keys(cases).map(chipStatusOf)).toStrictEqual(Object.values(cases));
	});

	it("accepts a callback signed by CHIP's key, and refuses one signed by another key, tampered, unsigned, malformed or not a purchase", async () => {
		const { gateway } = scripted([]);
		const paid = { ...PURCHASE, status: "paid" };
		const genuine = signedCallback(paid);
		expect(gateway.concernsPayment(genuine)).toBe(true);
		await expect(gateway.readCallback(genuine)).resolves.toStrictEqual({
			providerPaymentId: "pur_1",
			paymentId: "pi-1",
			status: "PAID",
			providerStatus: "paid",
			amountMinor: 2_500,
		});
		await expect(gateway.readCallback(signedCallback(paid, OTHER.privateKey))).resolves.toBeNull();
		await expect(gateway.readCallback({ rawBody: Buffer.from(genuine.rawBody.toString().replace("2500", "1")), headers: genuine.headers })).resolves.toBeNull();
		await expect(gateway.readCallback({ rawBody: genuine.rawBody, headers: {} })).resolves.toBeNull();
		await expect(gateway.readCallback({ rawBody: genuine.rawBody, headers: { "x-signature": "not base64 at all" } })).resolves.toBeNull();
		await expect(gateway.readCallback(signedCallback({ hello: "world" }))).resolves.toBeNull();
	});

	it("refunds through the API: done, or pending when the acquirer is slow", async () => {
		const { gateway, requests } = scripted([jsonAnswer({ id: "pay_9", status: "paid" }), jsonAnswer({ ...PURCHASE, status: "pending_refund" })]);
		await expect(gateway.refund("pur_1", 2_500)).resolves.toStrictEqual({ kind: "refunded" });
		await expect(gateway.refund("pur_1", 1_000)).resolves.toStrictEqual({ kind: "pending" });
		expect(requests.map((call) => [call.url, call.body])).toStrictEqual([
			[`${CHIP_COLLECT_BASE_URL}/purchases/pur_1/refund/`, '{"amount":2500}'],
			[`${CHIP_COLLECT_BASE_URL}/purchases/pur_1/refund/`, '{"amount":1000}'],
		]);
	});

	it("reads a purchase's status without a body, also one with no reference or total", async () => {
		const { gateway, requests } = scripted([jsonAnswer({ ...PURCHASE, status: "paid", reference: undefined, purchase: undefined })]);
		await expect(gateway.fetchStatus("pur_1")).resolves.toStrictEqual({
			providerPaymentId: "pur_1",
			paymentId: null,
			status: "PAID",
			providerStatus: "paid",
			amountMinor: null,
		});
		expect(requests.map((call) => ({ url: call.url, body: call.body }))).toStrictEqual([{ url: `${CHIP_COLLECT_BASE_URL}/purchases/pur_1/`, body: null }]);
	});

	it("reports an unreadable answer, a refused call or a purchase without a checkout as a gateway error", async () => {
		const { gateway } = scripted([
			jsonAnswer(["not", "a", "refund"]),
			jsonAnswer({ hello: "world" }),
			jsonAnswer({}, 400),
			jsonAnswer({ ...PURCHASE, checkout_url: null }, 201),
		]);
		await expect(gateway.refund("pur_1", 2_500)).rejects.toMatchObject({ gateway: "CHIP", reason: "unexpected answer" });
		await expect(gateway.fetchStatus("pur_1")).rejects.toBeInstanceOf(PaymentGatewayError);
		await expect(gateway.createCheckout(CHECKOUT)).rejects.toMatchObject({ reason: "HTTP 400" });
		await expect(gateway.createCheckout(CHECKOUT)).rejects.toStrictEqual(new PaymentGatewayError("CHIP", "no checkout_url"));
	});

	it("refuses settings with a blank key at construction (R7)", () => {
		expect(() => new ChipPaymentGateway({ ...SETTINGS, secretKey: "" })).toThrow();
	});

	it("verifies a callback, and identifies it by id, status and update time, named after its event type or status", () => {
		const { gateway } = scripted([]);
		const withEvent = signedCallback({ id: "pur_1", status: "paid", updated_on: 1_700_000_000, event_type: "purchase.paid" });
		expect(gateway.verifyCallback(withEvent)).toBe(true);
		expect(gateway.verifyCallback({ rawBody: withEvent.rawBody, headers: {} })).toBe(false);
		expect(gateway.callbackEnvelope(withEvent)).toStrictEqual({ deliveryId: "pur_1:paid:1700000000", eventType: "purchase.paid" });
		expect(chipCallbackEnvelope(signedCallback({ id: "pur_1", status: "created" }))).toStrictEqual({ deliveryId: "pur_1:created:", eventType: "created" });
		expect(chipCallbackEnvelope(signedCallback({ hello: "world" }))).toStrictEqual({ deliveryId: null, eventType: null });
	});

	it("exposes the full Collect client for everything beyond the port", async () => {
		const { gateway, requests } = scripted([{ kind: "response", status: 200, body: JSON.stringify("-----BEGIN PUBLIC KEY-----\nabc\n-----END PUBLIC KEY-----") }]);
		await expect(gateway.client.run((api) => api.getPublicKey())).resolves.toContain("BEGIN PUBLIC KEY");
		expect(requests.map((call) => call.url)).toStrictEqual([`${CHIP_COLLECT_BASE_URL}/public_key/`]);
	});
});
