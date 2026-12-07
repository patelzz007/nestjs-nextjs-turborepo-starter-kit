import { jsonAnswer, scriptedHttpClient, type ScriptedAnswer } from "@kit/effect/testing";
import { parseJsonBody, PaymentGatewayError, type CheckoutRequest, type GatewayCallback, type PaymentGatewayPort } from "@kit/payment-gateway";
import { verifyGatewayContract } from "@kit/payment-gateway/testing";
import { hmacSha256HeaderSignature } from "@kit/signature";
import { describe, expect, it } from "vitest";

import { HITPAY_BASE_URLS, HITPAY_EVENT_OBJECT_HEADER, HITPAY_EVENT_TYPE_HEADER, HITPAY_SIGNATURE_SCHEME, HitpayPaymentGateway } from "../index";

/** Sandbox settings with retries off, so each scripted answer is met exactly once. */
const SETTINGS = { apiKey: "api-key", salt: "webhook-salt", sandbox: true, retry: { attempts: 0, baseDelayMs: 1 } };
const CHECKOUT: CheckoutRequest = {
	paymentId: "pi-1",
	amountMinor: 59_900,
	currency: "MYR",
	description: "Order 12",
	payerName: "Nurul",
	payerEmail: "nurul@example.com",
	returnUrl: "https://app.example.com/pay/return",
	callbackUrl: "https://api.example.com/v1/payments/callbacks/hitpay",
};

/** A payment request as HitPay answers it (from the API reference's examples, 2026-12-03). */
const REQUEST = {
	id: "9ef68e2e-3569-4f69-9f68-04c7e4bb007c",
	name: "Nurul",
	email: "nurul@example.com",
	amount: "599.00",
	currency: "myr",
	status: "pending",
	purpose: "Order 12",
	reference_number: "pi-1",
	url: "https://securecheckout.sandbox.hit-pay.com/payment-request/@kit/9ef68e2e-3569-4f69-9f68-04c7e4bb007c/checkout",
	redirect_url: CHECKOUT.returnUrl,
	created_at: "2026-12-03T16:57:25",
	updated_at: "2026-12-03T16:57:25",
	payments: [],
};
const CHARGE = { id: "9e9be41c-2869-4b8c-8701-6c44af86b7d0", status: "succeeded", currency: "myr", amount: "599.00", refunded_amount: "0.00" };
const COMPLETED = { ...REQUEST, status: "completed", updated_at: "2026-12-03T16:58:02", payments: [CHARGE] };

/** A webhook as HitPay posts it: the JSON body, signed with `salt` in `Hitpay-Signature`. */
function webhook(body: object, salt = SETTINGS.salt, headers: Readonly<Record<string, string>> = {}): GatewayCallback {
	const rawBody = Buffer.from(JSON.stringify(body));
	return { rawBody, headers: { [HITPAY_SIGNATURE_SCHEME.header]: hmacSha256HeaderSignature(HITPAY_SIGNATURE_SCHEME, salt, rawBody), ...headers } };
}

/** A gateway over a scripted HitPay, and what it was sent. */
function scripted(
	answers: readonly ScriptedAnswer[],
	settings: object = SETTINGS,
): { readonly gateway: HitpayPaymentGateway; readonly requests: ReturnType<typeof scriptedHttpClient>["requests"] } {
	const script = scriptedHttpClient(answers);
	return { gateway: new HitpayPaymentGateway({ ...SETTINGS, ...settings }, script.layer), requests: script.requests };
}

describe("HitpayPaymentGateway", () => {
	it("keeps the payment adapter contract", async () => {
		const findings = await verifyGatewayContract({
			gateway: (): PaymentGatewayPort => scripted([jsonAnswer({ ...REQUEST, id: "pr_1" }, 201)]).gateway,
			paidCallback: (_gateway, id): GatewayCallback =>
				webhook({ id, status: "completed", reference_number: "pi-1", amount: "10.00", payments: [{ id: "ch_1", status: "succeeded" }] }),
			unsigned: (callback): GatewayCallback => ({ rawBody: callback.rawBody, headers: {} }),
		});
		expect(findings).toStrictEqual([]);
	});

	it("refuses settings with a blank key or salt at construction (R7)", () => {
		expect(() => new HitpayPaymentGateway({ ...SETTINGS, apiKey: "" })).toThrow();
		expect(() => new HitpayPaymentGateway({ ...SETTINGS, salt: "" })).toThrow();
	});

	it("creates a JSON payment request in the sandbox, with the decimal amount, the payment id as reference, and no per-request webhook", async () => {
		const { gateway, requests } = scripted([jsonAnswer(REQUEST, 201)]);
		await expect(gateway.createCheckout(CHECKOUT)).resolves.toStrictEqual({ providerPaymentId: REQUEST.id, checkoutUrl: REQUEST.url });
		const [call] = requests;
		expect(call?.url).toBe(`${HITPAY_BASE_URLS.sandbox}/payment-requests`);
		expect(call?.headers).toMatchObject({ "x-business-api-key": "api-key", "x-requested-with": "XMLHttpRequest", "content-type": "application/json" });
		expect(parseJsonBody(call?.body ?? "")).toStrictEqual({
			amount: "599.00",
			currency: "MYR",
			email: "nurul@example.com",
			name: "Nurul",
			purpose: "Order 12",
			reference_number: "pi-1",
			redirect_url: CHECKOUT.returnUrl,
			allow_repeated_payments: false,
		});
		await gateway.dispose();
	});

	it("uses the production host unless sandboxed, and reads a request's status without a body", async () => {
		const { gateway, requests } = scripted([jsonAnswer(COMPLETED)], { sandbox: false });
		await expect(gateway.fetchStatus(REQUEST.id)).resolves.toStrictEqual({
			providerPaymentId: REQUEST.id,
			paymentId: "pi-1",
			status: "PAID",
			providerStatus: "completed",
			amountMinor: 59_900,
		});
		expect(requests.map((call) => ({ url: call.url, body: call.body }))).toStrictEqual([{ url: `${HITPAY_BASE_URLS.production}/payment-requests/${REQUEST.id}`, body: null }]);
	});

	it("reads a request with no reference, amount or charges as belonging to no known payment, and amounts written as numbers", async () => {
		const { gateway } = scripted([
			jsonAnswer({ id: REQUEST.id, status: "pending", reference_number: null, payments: null }),
			jsonAnswer({ ...COMPLETED, amount: 100 }),
			jsonAnswer({ ...COMPLETED, amount: "1.005" }),
		]);
		await expect(gateway.fetchStatus(REQUEST.id)).resolves.toStrictEqual({
			providerPaymentId: REQUEST.id,
			paymentId: null,
			status: "PENDING",
			providerStatus: "pending",
			amountMinor: null,
		});
		await expect(gateway.fetchStatus(REQUEST.id)).resolves.toMatchObject({ amountMinor: 10_000 });
		await expect(gateway.fetchStatus(REQUEST.id)).resolves.toMatchObject({ amountMinor: null });
	});

	it("accepts a webhook signed with the endpoint's salt, and refuses one signed with another salt, tampered, unsigned or unreadable", async () => {
		const { gateway } = scripted([]);
		const genuine = webhook(COMPLETED);
		expect(gateway.verifyCallback(genuine)).toBe(true);
		await expect(gateway.readCallback(genuine)).resolves.toStrictEqual({
			providerPaymentId: REQUEST.id,
			paymentId: "pi-1",
			status: "PAID",
			providerStatus: "completed",
			amountMinor: 59_900,
		});
		await expect(gateway.readCallback(webhook(COMPLETED, "another-salt"))).resolves.toBeNull();
		await expect(gateway.readCallback({ rawBody: Buffer.from(genuine.rawBody.toString().replace("599.00", "1.00")), headers: genuine.headers })).resolves.toBeNull();
		await expect(gateway.readCallback({ rawBody: genuine.rawBody, headers: {} })).resolves.toBeNull();
		await expect(gateway.readCallback(webhook({ hello: "world" }))).resolves.toBeNull();
	});

	it("reads a charge of a payment request by asking HitPay for the request, and reads no other event", async () => {
		const { gateway, requests } = scripted([jsonAnswer({ ...COMPLETED, payments: [{ ...CHARGE, status: "refunded" }] })]);
		const refundedInDashboard = webhook({ id: CHARGE.id, status: "refunded", payment_request_id: REQUEST.id }, SETTINGS.salt, {
			[HITPAY_EVENT_OBJECT_HEADER]: "charge",
			[HITPAY_EVENT_TYPE_HEADER]: "updated",
		});
		const payout = webhook({ id: "payout-1", status: "succeeded" }, SETTINGS.salt, { [HITPAY_EVENT_OBJECT_HEADER]: "payout", [HITPAY_EVENT_TYPE_HEADER]: "created" });

		await expect(gateway.readCallback(refundedInDashboard)).resolves.toMatchObject({ providerPaymentId: REQUEST.id, status: "REFUNDED" });
		expect(requests.map((call) => call.url)).toStrictEqual([`${HITPAY_BASE_URLS.sandbox}/payment-requests/${REQUEST.id}`]);
		expect(gateway.concernsPayment(refundedInDashboard)).toBe(true);
		expect(gateway.concernsPayment(payout)).toBe(false);
		await expect(gateway.readCallback(payout)).resolves.toBeNull();
		expect(gateway.callbackEnvelope(webhook(COMPLETED))).toStrictEqual({ deliveryId: `${REQUEST.id}:completed:2026-12-03T16:58:02`, eventType: "completed" });
	});

	it("refunds through the succeeded charge's id with the decimal amount: done, or pending", async () => {
		const { gateway, requests } = scripted([
			jsonAnswer(COMPLETED),
			jsonAnswer({ id: "rf_1", payment_id: CHARGE.id, amount_refunded: 5.99, status: "succeeded" }),
			jsonAnswer({ ...COMPLETED, payments: [{ ...CHARGE, status: "partially_refunded", refunded_amount: "5.99" }] }),
			jsonAnswer({ id: "rf_2", payment_id: CHARGE.id, status: "pending" }),
		]);
		await expect(gateway.refund(REQUEST.id, 599)).resolves.toStrictEqual({ kind: "refunded" });
		await expect(gateway.refund(REQUEST.id, 1_000)).resolves.toStrictEqual({ kind: "pending" });
		const refunds = requests.filter((call) => call.url.endsWith("/refund"));
		expect(refunds.map((call) => parseJsonBody(call.body ?? ""))).toStrictEqual([
			{ payment_id: CHARGE.id, amount: "5.99" },
			{ payment_id: CHARGE.id, amount: "10.00" },
		]);
	});

	it("refuses to refund a request without a succeeded charge, or on an answer it does not recognise", async () => {
		const { gateway } = scripted([jsonAnswer(REQUEST), jsonAnswer({ ...COMPLETED, payments: null }), jsonAnswer(COMPLETED), jsonAnswer(["not", "a", "refund"])]);
		await expect(gateway.refund(REQUEST.id, 599)).rejects.toMatchObject({ reason: "no succeeded charge to refund" });
		await expect(gateway.refund(REQUEST.id, 599)).rejects.toMatchObject({ reason: "no succeeded charge to refund" });
		await expect(gateway.refund(REQUEST.id, 599)).rejects.toMatchObject({ reason: "unexpected answer", retryable: false });
	});

	it("reports a refused call, an answer that is not a request, or one without a checkout url as a gateway error; a 429 is retryable", async () => {
		const { gateway } = scripted([
			jsonAnswer({}, 429),
			jsonAnswer({}, 422),
			{ kind: "response", status: 201, body: "<html>" },
			jsonAnswer({ ...REQUEST, url: undefined }, 201),
		]);
		await expect(gateway.createCheckout(CHECKOUT)).rejects.toMatchObject({ gateway: "HITPAY", reason: "HTTP 429", retryable: true });
		await expect(gateway.createCheckout(CHECKOUT)).rejects.toMatchObject({ reason: "HTTP 422", retryable: false });
		await expect(gateway.createCheckout(CHECKOUT)).rejects.toMatchObject({ reason: "unexpected answer" });
		await expect(gateway.createCheckout(CHECKOUT)).rejects.toStrictEqual(new PaymentGatewayError("HITPAY", "no checkout url"));
	});

	it("exposes the full client for everything beyond the port", async () => {
		const { gateway, requests } = scripted([jsonAnswer([{ id: "plan_1", name: "Pro", cycle: "monthly" }])]);
		await expect(gateway.client.run((api) => api.listSubscriptionPlans())).resolves.toStrictEqual({
			items: [{ id: "plan_1", name: "Pro", cycle: "monthly" }],
			nextCursor: null,
		});
		expect(requests.map((call) => call.url)).toStrictEqual([`${HITPAY_BASE_URLS.sandbox}/subscription-plan`]);
	});
});
