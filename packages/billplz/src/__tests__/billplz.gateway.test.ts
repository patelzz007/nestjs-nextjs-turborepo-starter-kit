import { jsonAnswer, scriptedHttpClient, type ScriptedAnswer } from "@kit/effect/testing";
import { parseJsonBody, PaymentGatewayError, type CheckoutRequest, type GatewayCallback, type PaymentGatewayPort } from "@kit/payment-gateway";
import { verifyGatewayContract } from "@kit/payment-gateway/testing";
import { describe, expect, it } from "vitest";

import { BILLPLZ_BASE_URLS, BillplzPaymentGateway, billplzCallbackEnvelope, billplzSignature, billplzStatusOf } from "../index";

const SETTINGS = { apiKey: "api-key", collectionId: "col_1", xSignatureKey: "x-signature-key", sandbox: true, retry: { attempts: 0, baseDelayMs: 1 } };
const CHECKOUT: CheckoutRequest = {
	paymentId: "pi-1",
	amountMinor: 1_500,
	currency: "MYR",
	description: "Order 42",
	payerName: "Aisyah",
	payerEmail: "aisyah@example.com",
	returnUrl: "https://app.example.com/pay/return",
	callbackUrl: "https://api.example.com/v1/payments/callbacks/billplz",
};
const BILL = { id: "bill_1", url: "https://www.billplz-sandbox.com/bills/bill_1", paid: false, state: "due", amount: 1_500, reference_1: "pi-1" };
const PAID_FIELDS = {
	id: "bill_1",
	collection_id: "col_1",
	paid: "true",
	state: "paid",
	amount: "1500",
	paid_amount: "1500",
	due_at: "2026-11-03",
	email: "aisyah@example.com",
	mobile: "",
	name: "AISYAH",
	url: BILL.url,
	paid_at: "2026-11-03 12:00:00 +0800",
};

/** A callback body as Billplz posts it, signed with `key`. */
function callback(fields: Readonly<Record<string, string>>, key: string = SETTINGS.xSignatureKey): GatewayCallback {
	return { rawBody: Buffer.from(new URLSearchParams({ ...fields, x_signature: billplzSignature(new Map(Object.entries(fields)), key) }).toString()), headers: {} };
}

/** A gateway over a scripted Billplz, and what it was sent. */
function scripted(
	answers: readonly ScriptedAnswer[],
	settings: object = {},
): { readonly gateway: BillplzPaymentGateway; readonly requests: ReturnType<typeof scriptedHttpClient>["requests"] } {
	const script = scriptedHttpClient(answers);
	return { gateway: new BillplzPaymentGateway({ ...SETTINGS, ...settings }, script.layer), requests: script.requests };
}

describe("BillplzPaymentGateway", () => {
	it("keeps the payment adapter contract", async () => {
		const findings = await verifyGatewayContract({
			gateway: (): PaymentGatewayPort => scripted([jsonAnswer(BILL)]).gateway,
			paidCallback: (_gateway, id): GatewayCallback => callback({ id, paid: "true", state: "paid", amount: "1000" }),
			unsigned: (signed): GatewayCallback => {
				const fields = new URLSearchParams(signed.rawBody.toString());
				fields.delete("x_signature");
				return { rawBody: Buffer.from(fields.toString()), headers: {} };
			},
		});
		expect(findings).toStrictEqual([]);
	});

	it("refuses settings with a blank key at construction (R7)", () => {
		expect(() => new BillplzPaymentGateway({ ...SETTINGS, apiKey: "" })).toThrow();
	});

	it("creates a bill in the sandbox with Basic auth, the amount in sen and the payment id as reference", async () => {
		const { gateway, requests } = scripted([jsonAnswer(BILL)]);
		await expect(gateway.createCheckout(CHECKOUT)).resolves.toStrictEqual({ providerPaymentId: "bill_1", checkoutUrl: BILL.url });
		const [call] = requests;
		expect(call?.url).toBe(`${BILLPLZ_BASE_URLS.sandbox}/v3/bills`);
		expect(call?.headers.authorization).toBe(`Basic ${Buffer.from("api-key:").toString("base64")}`);
		expect(parseJsonBody(call?.body ?? "")).toStrictEqual({
			collection_id: "col_1",
			email: "aisyah@example.com",
			name: "Aisyah",
			amount: 1_500,
			description: "Order 42",
			callback_url: CHECKOUT.callbackUrl,
			redirect_url: CHECKOUT.returnUrl,
			reference_1_label: "Payment",
			reference_1: "pi-1",
		});
		await gateway.dispose();
	});

	it("uses the production host unless sandboxed, and reads a bill's status; a bill without a reference belongs to no known payment", async () => {
		const { gateway, requests } = scripted([jsonAnswer({ ...BILL, paid: true, state: "paid" }), jsonAnswer({ ...BILL, reference_1: undefined })], { sandbox: false });
		await expect(gateway.fetchStatus("bill_1")).resolves.toStrictEqual({
			providerPaymentId: "bill_1",
			paymentId: "pi-1",
			status: "PAID",
			providerStatus: "paid",
			amountMinor: 1_500,
		});
		await expect(gateway.fetchStatus("bill_1")).resolves.toMatchObject({ paymentId: null, status: "PENDING" });
		expect(requests.map((call) => call.url)).toStrictEqual([`${BILLPLZ_BASE_URLS.production}/v3/bills/bill_1`, `${BILLPLZ_BASE_URLS.production}/v3/bills/bill_1`]);
	});

	it("maps bill states: paid, due, deleted", () => {
		expect([billplzStatusOf(true, "paid"), billplzStatusOf(false, "due"), billplzStatusOf(false, "deleted")]).toStrictEqual(["PAID", "PENDING", "CANCELLED"]);
	});

	it("accepts a correctly signed callback, and refuses a forged, tampered, unsigned or non-bill one", async () => {
		const { gateway } = scripted([]);
		const genuine = callback(PAID_FIELDS);
		expect(gateway.verifyCallback(genuine)).toBe(true);
		expect(gateway.concernsPayment(genuine)).toBe(true);
		await expect(gateway.readCallback(genuine)).resolves.toStrictEqual({
			providerPaymentId: "bill_1",
			paymentId: null,
			status: "PAID",
			providerStatus: "paid",
			amountMinor: 1_500,
		});
		await expect(gateway.readCallback(callback(PAID_FIELDS, "someone-else"))).resolves.toBeNull();
		await expect(gateway.readCallback({ rawBody: Buffer.from(genuine.rawBody.toString().replace("amount=1500", "amount=1")), headers: {} })).resolves.toBeNull();
		await expect(gateway.readCallback({ rawBody: Buffer.from(new URLSearchParams(PAID_FIELDS).toString()), headers: {} })).resolves.toBeNull();
		await expect(gateway.readCallback(callback({ id: "bill_1" }))).resolves.toBeNull();
	});

	it("identifies a callback by id, state, paid and paid_at (empty until paid), named after its state", () => {
		const { gateway } = scripted([]);
		expect(gateway.callbackEnvelope(callback(PAID_FIELDS))).toStrictEqual({ deliveryId: "bill_1:paid:true:2026-11-03 12:00:00 +0800", eventType: "paid" });
		expect(billplzCallbackEnvelope({ rawBody: Buffer.from("id=bill_1&state=due&paid=false"), headers: {} })).toStrictEqual({
			deliveryId: "bill_1:due:false:",
			eventType: "due",
		});
		expect(billplzCallbackEnvelope({ rawBody: Buffer.from("id=bill_1"), headers: {} })).toStrictEqual({ deliveryId: null, eventType: null });
	});

	it("can't refund through the API, and reports a refused or unreadable answer as a gateway error", async () => {
		const { gateway } = scripted([jsonAnswer({}, 422), { kind: "response", status: 200, body: "<html>" }]);
		await expect(gateway.refund()).resolves.toStrictEqual({ kind: "unsupported" });
		await expect(gateway.createCheckout(CHECKOUT)).rejects.toBeInstanceOf(PaymentGatewayError);
		await expect(gateway.fetchStatus("bill_1")).rejects.toMatchObject({ gateway: "BILLPLZ", reason: "unexpected answer", retryable: false });
	});

	it("exposes the full client for everything beyond the port", async () => {
		const { gateway, requests } = scripted([jsonAnswer({ rank: 0 })]);
		await expect(gateway.client.run((api) => api.getWebhookRank())).resolves.toStrictEqual({ rank: 0 });
		expect(requests.map((call) => call.url)).toStrictEqual([`${BILLPLZ_BASE_URLS.sandbox}/v4/webhook_rank`]);
	});
});
