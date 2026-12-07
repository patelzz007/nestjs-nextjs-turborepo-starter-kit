import { jsonAnswer, scriptedHttpClient } from "@kit/effect/testing";
import { parseJsonBody } from "@kit/payment-gateway";
import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import { HITPAY_BASE_URLS, HitpayClient, hitpayEndpoint, HitpayOptionsSchema, type HitpayApi, type HitpayProgram } from "../index";

const OPTIONS = { apiKey: "api-key", salt: "salt", sandbox: true, retry: { attempts: 0, baseDelayMs: 1 } };
const BASE = HITPAY_BASE_URLS.sandbox;
const REQUEST = { id: "pr/1", status: "pending", url: "https://securecheckout.sandbox.hit-pay.com/pr_1", amount: "10.00" };
const CHARGE = { id: "ch_1", status: "succeeded", amount: "10.00", payment_request_id: "pr_1" };
const ATTEMPT = { id: "at_1", status: "failed", failure: { code: "card_declined", message: "Declined" } };
const REFUND = { id: "rf_1", status: "succeeded", payment_id: "ch_1", amount_refunded: 5 };
const BALANCE = { currency: "myr", wallets: { available: "1.00", deposit: "0.00", pending: "2.00", reserve: "0.00" } };
const TRANSACTION = { id: "bt_1", amount: "1.00", currency: "myr", type: "charge" };
const PAYOUT = { id: "po_1", status: "paid", amount: "100.00" };
const PLAN = { id: "plan_1", name: "Pro", cycle: "monthly", amount: 29 };
const BILLING = { id: "rb_1", status: "active", customer_email: "a@example.com", payment_method: { card: { brand: "visa", last4: "4242" } } };
const SAVED_CHARGE = { payment_id: "ch_2", recurring_billing_id: "rb_1", amount: 15, currency: "myr", status: "succeeded" };
const ENDPOINT = { id: "we_1", business_id: "b_1", name: "payments", url: "https://api.example.com/hooks", event_types: ["payment_request.completed"] };
const PAGE = (item: object): object => ({ data: [item], meta: { per_page: 1, next_cursor: "c2", prev_cursor: null } });

/** An acknowledged operation's program, answering `undefined` so it fits the table's one call type. */
const acknowledged = (program: HitpayProgram<void>): HitpayProgram<undefined> => Effect.as(program, undefined);

/** One operation: what it is called with, what HitPay answers, and the request it must send. */
interface OperationCase {
	readonly name: string;
	readonly call: (api: HitpayApi) => HitpayProgram<object | undefined>;
	readonly answer: object;
	readonly status?: number;
	readonly method: string;
	readonly url: string;
	readonly body?: object;
	readonly result: object | undefined;
}

const LISTED = (item: object): object => ({ items: [item], nextCursor: null });
const PAGED = (item: object): object => ({ items: [item], nextCursor: "c2" });

const CASES: readonly OperationCase[] = [
	{
		name: "createPaymentRequest",
		call: (api) => api.createPaymentRequest({ amount: "10.00", currency: "MYR", reference_number: "pi-1" }),
		answer: REQUEST,
		method: "POST",
		url: `${BASE}/payment-requests`,
		body: { amount: "10.00", currency: "MYR", reference_number: "pi-1" },
		result: REQUEST,
	},
	{
		name: "listPaymentRequests",
		call: (api) => api.listPaymentRequests({ per_page: 1, current_page: 2 }),
		answer: [REQUEST],
		method: "GET",
		url: `${BASE}/payment-requests?per_page=1&current_page=2`,
		result: LISTED(REQUEST),
	},
	{ name: "getPaymentRequest", call: (api) => api.getPaymentRequest("pr/1"), answer: REQUEST, method: "GET", url: `${BASE}/payment-requests/pr%2F1`, result: REQUEST },
	{
		name: "updatePaymentRequest",
		call: (api) => api.updatePaymentRequest("pr_1", { amount: "12.00", currency: "MYR" }),
		answer: REQUEST,
		method: "PUT",
		url: `${BASE}/payment-requests/pr_1`,
		body: { amount: "12.00", currency: "MYR" },
		result: REQUEST,
	},
	{
		name: "deletePaymentRequest",
		call: (api) => acknowledged(api.deletePaymentRequest("pr_1")),
		answer: {},
		status: 204,
		method: "DELETE",
		url: `${BASE}/payment-requests/pr_1`,
		result: undefined,
	},
	{
		name: "listCharges",
		call: (api) => api.listCharges({ status: "succeeded" }),
		answer: PAGE(CHARGE),
		method: "GET",
		url: `${BASE}/charges?status=succeeded`,
		result: PAGED(CHARGE),
	},
	{ name: "getCharge", call: (api) => api.getCharge("ch_1"), answer: CHARGE, method: "GET", url: `${BASE}/charges/ch_1`, result: CHARGE },
	{
		name: "listPaymentAttempts",
		call: (api) => api.listPaymentAttempts("ch_1", { status: "failed" }),
		answer: { data: [ATTEMPT] },
		method: "GET",
		url: `${BASE}/charges/ch_1/payment-attempts?status=failed`,
		result: LISTED(ATTEMPT),
	},
	{
		name: "createRefund",
		call: (api) => api.createRefund({ payment_id: "ch_1", amount: "5.00" }),
		answer: REFUND,
		method: "POST",
		url: `${BASE}/refund`,
		body: { payment_id: "ch_1", amount: "5.00" },
		result: REFUND,
	},
	{ name: "getRefund", call: (api) => api.getRefund("rf_1"), answer: REFUND, method: "GET", url: `${BASE}/refund/rf_1`, result: REFUND },
	{ name: "listBalances", call: (api) => api.listBalances(), answer: [BALANCE], method: "GET", url: `${BASE}/balances`, result: LISTED(BALANCE) },
	{
		name: "listBalanceTransactions",
		call: (api) => api.listBalanceTransactions("hitpay", { per_page: 1 }),
		answer: PAGE(TRANSACTION),
		method: "GET",
		url: `${BASE}/balances/hitpay/transactions?per_page=1`,
		result: PAGED(TRANSACTION),
	},
	{ name: "listPayouts", call: (api) => api.listPayouts(), answer: PAGE(PAYOUT), method: "GET", url: `${BASE}/payouts`, result: PAGED(PAYOUT) },
	{ name: "getPayout", call: (api) => api.getPayout("po_1"), answer: PAYOUT, method: "GET", url: `${BASE}/payouts/po_1`, result: PAYOUT },
	{
		name: "createSubscriptionPlan",
		call: (api) => api.createSubscriptionPlan({ name: "Pro", cycle: "monthly", amount: "29.00" }),
		answer: PLAN,
		method: "POST",
		url: `${BASE}/subscription-plan`,
		body: { name: "Pro", cycle: "monthly", amount: "29.00" },
		result: PLAN,
	},
	{ name: "listSubscriptionPlans", call: (api) => api.listSubscriptionPlans(), answer: [PLAN], method: "GET", url: `${BASE}/subscription-plan`, result: LISTED(PLAN) },
	{ name: "getSubscriptionPlan", call: (api) => api.getSubscriptionPlan("plan_1"), answer: PLAN, method: "GET", url: `${BASE}/subscription-plan/plan_1`, result: PLAN },
	{
		name: "updateSubscriptionPlan",
		call: (api) => api.updateSubscriptionPlan("plan_1", { name: "Pro", cycle: "custom", cycle_frequency: "week", cycle_repeat: 2, amount: "39.00" }),
		answer: PLAN,
		method: "PUT",
		url: `${BASE}/subscription-plan/plan_1`,
		body: { name: "Pro", cycle: "custom", cycle_frequency: "week", cycle_repeat: 2, amount: "39.00" },
		result: PLAN,
	},
	{
		name: "deleteSubscriptionPlan",
		call: (api) => acknowledged(api.deleteSubscriptionPlan("plan_1")),
		answer: { message: "ok" },
		method: "DELETE",
		url: `${BASE}/subscription-plan/plan_1`,
		result: undefined,
	},
	{
		name: "createRecurringBilling",
		call: (api) => api.createRecurringBilling({ plan_id: null, customer_email: "a@example.com", save_card: true, name: "Card on file", amount: "1.00" }),
		answer: BILLING,
		method: "POST",
		url: `${BASE}/recurring-billing`,
		body: { plan_id: null, customer_email: "a@example.com", save_card: true, name: "Card on file", amount: "1.00" },
		result: BILLING,
	},
	{
		name: "listRecurringBillings",
		call: (api) => api.listRecurringBillings({ customer_email: "a@example.com" }),
		answer: [BILLING],
		method: "GET",
		url: `${BASE}/recurring-billing?customer_email=a%40example.com`,
		result: LISTED(BILLING),
	},
	{ name: "getRecurringBilling", call: (api) => api.getRecurringBilling("rb_1"), answer: BILLING, method: "GET", url: `${BASE}/recurring-billing/rb_1`, result: BILLING },
	{
		name: "updateRecurringBilling",
		call: (api) => api.updateRecurringBilling("rb_1", { amount: "39.00" }),
		answer: BILLING,
		method: "PUT",
		url: `${BASE}/recurring-billing/rb_1`,
		body: { amount: "39.00" },
		result: BILLING,
	},
	{
		name: "deleteRecurringBilling",
		call: (api) => acknowledged(api.deleteRecurringBilling("rb_1")),
		answer: {},
		method: "DELETE",
		url: `${BASE}/recurring-billing/rb_1`,
		result: undefined,
	},
	{
		name: "chargeSavedCard",
		call: (api) => api.chargeSavedCard("rb_1", { amount: "15.00", currency: "MYR" }),
		answer: SAVED_CHARGE,
		method: "POST",
		url: `${BASE}/charge/recurring-billing/rb_1`,
		body: { amount: "15.00", currency: "MYR" },
		result: SAVED_CHARGE,
	},
	{
		name: "createWebhookEndpoint",
		call: (api) => api.createWebhookEndpoint({ name: "payments", url: ENDPOINT.url, event_types: ENDPOINT.event_types }),
		answer: ENDPOINT,
		method: "POST",
		url: `${BASE}/webhook-events`,
		body: { name: "payments", url: ENDPOINT.url, event_types: ENDPOINT.event_types },
		result: ENDPOINT,
	},
	{ name: "listWebhookEndpoints", call: (api) => api.listWebhookEndpoints(), answer: [ENDPOINT], method: "GET", url: `${BASE}/webhook-events`, result: LISTED(ENDPOINT) },
	{ name: "getWebhookEndpoint", call: (api) => api.getWebhookEndpoint("we_1"), answer: ENDPOINT, method: "GET", url: `${BASE}/webhook-events/we_1`, result: ENDPOINT },
	{
		name: "updateWebhookEndpoint",
		call: (api) => api.updateWebhookEndpoint("we_1", { name: "payments", url: ENDPOINT.url, event_types: ["charge.updated"] }),
		answer: ENDPOINT,
		method: "PUT",
		url: `${BASE}/webhook-events/we_1`,
		body: { name: "payments", url: ENDPOINT.url, event_types: ["charge.updated"] },
		result: ENDPOINT,
	},
	{
		name: "deleteWebhookEndpoint",
		call: (api) => acknowledged(api.deleteWebhookEndpoint("we_1")),
		answer: {},
		method: "DELETE",
		url: `${BASE}/webhook-events/we_1`,
		result: undefined,
	},
];

describe("HitpayApi", () => {
	it.each(CASES)("$name sends $method $url and reads the answer", async ({ call, answer, status, method, url, body, result }) => {
		const script = scriptedHttpClient([jsonAnswer(answer, status)]);
		const client = new HitpayClient(OPTIONS, script.layer);
		await expect(client.run(call)).resolves.toStrictEqual(result);
		const [sent] = script.requests;
		expect({ method: sent?.method, url: sent?.url }).toStrictEqual({ method, url });
		expect(sent?.body === null || sent?.body === undefined ? undefined : parseJsonBody(sent.body)).toStrictEqual(body);
		expect(sent?.headers["x-business-api-key"]).toBe("api-key");
		await client.dispose();
	});

	it("covers every operation the API class offers", () => {
		const offered = Object.getOwnPropertyNames(Object.getPrototypeOf(new HitpayClient(OPTIONS).api)).filter((name) => name !== "constructor");
		expect(CASES.map((operation) => operation.name).sort()).toStrictEqual(offered.sort());
	});

	it("rejects a vendor failure as a VendorCallFailure naming HitPay and the operation", async () => {
		const client = new HitpayClient(OPTIONS, scriptedHttpClient([jsonAnswer({ message: "Not found" }, 404)]).layer);
		await expect(client.run((api) => api.getCharge("missing"))).rejects.toMatchObject({
			code: "VENDOR_REJECTED",
			details: { vendor: "hitpay", operation: "getCharge", status: 404 },
		});
	});
});

describe("HitPay options", () => {
	it("fill the call policy defaults and pick the environment's host", () => {
		const options = HitpayOptionsSchema.parse({ apiKey: "k", salt: "s", sandbox: false });
		expect(options.retry.attempts).toBeGreaterThan(0);
		expect(hitpayEndpoint(options).baseUrl).toBe(HITPAY_BASE_URLS.production);
		expect(hitpayEndpoint({ ...options, sandbox: true }).baseUrl).toBe(HITPAY_BASE_URLS.sandbox);
	});
});
