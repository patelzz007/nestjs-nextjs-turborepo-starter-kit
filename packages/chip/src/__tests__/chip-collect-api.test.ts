import { jsonAnswer, scriptedHttpClient } from "@kit/effect/testing";
import { parseJsonBody } from "@kit/payment-gateway";
import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import { CHIP_COLLECT_BASE_URL, ChipClient, chipCollectEndpoint, ChipOptionsSchema, ChipPaymentSchema, type ChipCollectApi, type ChipProgram } from "../index";

const OPTIONS = { secretKey: "secret", brandId: "brand-1", publicKeyPem: "pem", retry: { attempts: 0, baseDelayMs: 1 } };
const BASE = CHIP_COLLECT_BASE_URL;
const PURCHASE = { id: "pur_1", status: "created", reference: "pi-1", checkout_url: "https://gate.chip-in.asia/p/pur_1/", purchase: { total: 2_500 } };
const PURCHASE_INPUT = { brand_id: "brand-1", client: { email: "a@example.com" }, purchase: { products: [{ name: "Order", price: 2_500 }] }, reference: "pi-1" };
const METHODS = { available_payment_methods: ["fpx", "visa"], names: { fpx: "FPX" } };
const CLIENT = { id: "cl_1", email: "a@example.com", full_name: "A" };
const PAGE = (item: object): object => ({ results: [item], next: null, previous: null });
const TOKEN = { recurring_token: "pur_0", payment_method: "visa", description: "Visa 4242" };
const WEBHOOK = { id: "wh_1", title: "payments", callback: "https://api.example.com/chip", events: ["purchase.paid"], public_key: "pem" };
const BALANCES = { MYR: { balance: 1_000, available_balance: 900 } };
const TURNOVER = { incoming: { MYR: { count: 1, fee_sell: 0 } }, outgoing: {} };
const STATEMENT = { id: "st_1", status: "queued", format: "csv", download_url: null };

/** An acknowledged operation's program, answering `undefined` so it fits the table's one call type. */
const acknowledged = (program: ChipProgram<void>): ChipProgram<undefined> => Effect.as(program, undefined);

/** One operation: what it is called with, what CHIP answers, and the request it must send. */
interface OperationCase {
	readonly name: string;
	readonly call: (api: ChipCollectApi) => ChipProgram<object | string | undefined>;
	readonly answer: object | string;
	readonly method: string;
	readonly url: string;
	readonly body?: object;
	readonly result: object | string | undefined;
}

const CASES: readonly OperationCase[] = [
	{
		name: "createPurchase",
		call: (api) => api.createPurchase(PURCHASE_INPUT),
		answer: PURCHASE,
		method: "POST",
		url: `${BASE}/purchases/`,
		body: PURCHASE_INPUT,
		result: PURCHASE,
	},
	{ name: "getPurchase", call: (api) => api.getPurchase("pur/1"), answer: PURCHASE, method: "GET", url: `${BASE}/purchases/pur%2F1/`, result: PURCHASE },
	{ name: "cancelPurchase", call: (api) => api.cancelPurchase("pur_1"), answer: PURCHASE, method: "POST", url: `${BASE}/purchases/pur_1/cancel/`, result: PURCHASE },
	{ name: "releasePurchase", call: (api) => api.releasePurchase("pur_1"), answer: PURCHASE, method: "POST", url: `${BASE}/purchases/pur_1/release/`, result: PURCHASE },
	{
		name: "capturePurchase",
		call: (api) => api.capturePurchase("pur_1", 1_500),
		answer: PURCHASE,
		method: "POST",
		url: `${BASE}/purchases/pur_1/capture/`,
		body: { amount: 1_500 },
		result: PURCHASE,
	},
	{
		name: "chargePurchase",
		call: (api) => api.chargePurchase("pur_2", "pur_0"),
		answer: PURCHASE,
		method: "POST",
		url: `${BASE}/purchases/pur_2/charge/`,
		body: { recurring_token: "pur_0" },
		result: PURCHASE,
	},
	{
		name: "deleteRecurringToken",
		call: (api) => api.deleteRecurringToken("pur_0"),
		answer: PURCHASE,
		method: "POST",
		url: `${BASE}/purchases/pur_0/delete_recurring_token/`,
		result: PURCHASE,
	},
	{
		name: "refundPurchase",
		call: (api) => api.refundPurchase("pur_1"),
		answer: { id: "pay_1", status: "success" },
		method: "POST",
		url: `${BASE}/purchases/pur_1/refund/`,
		result: { id: "pay_1", status: "success" },
	},
	{
		name: "markPurchaseAsPaid",
		call: (api) => api.markPurchaseAsPaid("pur_1", 1_700_000_000),
		answer: PURCHASE,
		method: "POST",
		url: `${BASE}/purchases/pur_1/mark_as_paid/`,
		body: { paid_on: 1_700_000_000 },
		result: PURCHASE,
	},
	{ name: "resendInvoice", call: (api) => api.resendInvoice("pur_1"), answer: PURCHASE, method: "POST", url: `${BASE}/purchases/pur_1/resend_invoice/`, result: PURCHASE },
	{
		name: "listPaymentMethods",
		call: (api) => api.listPaymentMethods({ brand_id: "brand-1", currency: "MYR", recurring: true }),
		answer: METHODS,
		method: "GET",
		url: `${BASE}/payment_methods/?brand_id=brand-1&currency=MYR&recurring=true`,
		result: METHODS,
	},
	{
		name: "createClient",
		call: (api) => api.createClient({ email: "a@example.com", full_name: "A" }),
		answer: CLIENT,
		method: "POST",
		url: `${BASE}/clients/`,
		body: { email: "a@example.com", full_name: "A" },
		result: CLIENT,
	},
	{
		name: "listClients",
		call: (api) => api.listClients({ q: "a@example.com" }),
		answer: PAGE(CLIENT),
		method: "GET",
		url: `${BASE}/clients/?q=a%40example.com`,
		result: PAGE(CLIENT),
	},
	{ name: "getClient", call: (api) => api.getClient("cl_1"), answer: CLIENT, method: "GET", url: `${BASE}/clients/cl_1/`, result: CLIENT },
	{
		name: "replaceClient",
		call: (api) => api.replaceClient("cl_1", { email: "b@example.com" }),
		answer: CLIENT,
		method: "PUT",
		url: `${BASE}/clients/cl_1/`,
		body: { email: "b@example.com" },
		result: CLIENT,
	},
	{
		name: "updateClient",
		call: (api) => api.updateClient("cl_1", { phone: "+60123" }),
		answer: CLIENT,
		method: "PATCH",
		url: `${BASE}/clients/cl_1/`,
		body: { phone: "+60123" },
		result: CLIENT,
	},
	{ name: "deleteClient", call: (api) => acknowledged(api.deleteClient("cl_1")), answer: {}, method: "DELETE", url: `${BASE}/clients/cl_1/`, result: undefined },
	{
		name: "listRecurringTokens",
		call: (api) => api.listRecurringTokens("cl_1"),
		answer: PAGE(TOKEN),
		method: "GET",
		url: `${BASE}/clients/cl_1/recurring_tokens/`,
		result: PAGE(TOKEN),
	},
	{
		name: "getRecurringToken",
		call: (api) => api.getRecurringToken("cl_1", "pur_0"),
		answer: TOKEN,
		method: "GET",
		url: `${BASE}/clients/cl_1/recurring_tokens/pur_0/`,
		result: TOKEN,
	},
	{
		name: "deleteClientRecurringToken",
		call: (api) => acknowledged(api.deleteClientRecurringToken("cl_1", "pur_0")),
		answer: {},
		method: "DELETE",
		url: `${BASE}/clients/cl_1/recurring_tokens/pur_0/`,
		result: undefined,
	},
	{
		name: "createWebhook",
		call: (api) => api.createWebhook({ title: "payments", callback: WEBHOOK.callback, events: ["purchase.paid"] }),
		answer: WEBHOOK,
		method: "POST",
		url: `${BASE}/webhooks/`,
		body: { title: "payments", callback: WEBHOOK.callback, events: ["purchase.paid"] },
		result: WEBHOOK,
	},
	{ name: "listWebhooks", call: (api) => api.listWebhooks(), answer: { results: [WEBHOOK] }, method: "GET", url: `${BASE}/webhooks/`, result: PAGE(WEBHOOK) },
	{ name: "getWebhook", call: (api) => api.getWebhook("wh_1"), answer: WEBHOOK, method: "GET", url: `${BASE}/webhooks/wh_1/`, result: WEBHOOK },
	{
		name: "replaceWebhook",
		call: (api) => api.replaceWebhook("wh_1", { title: "payments", callback: WEBHOOK.callback, all_events: true }),
		answer: WEBHOOK,
		method: "PUT",
		url: `${BASE}/webhooks/wh_1/`,
		body: { title: "payments", callback: WEBHOOK.callback, all_events: true },
		result: WEBHOOK,
	},
	{
		name: "updateWebhook",
		call: (api) => api.updateWebhook("wh_1", { title: "p", callback: WEBHOOK.callback }),
		answer: WEBHOOK,
		method: "PATCH",
		url: `${BASE}/webhooks/wh_1/`,
		body: { title: "p", callback: WEBHOOK.callback },
		result: WEBHOOK,
	},
	{ name: "deleteWebhook", call: (api) => acknowledged(api.deleteWebhook("wh_1")), answer: {}, method: "DELETE", url: `${BASE}/webhooks/wh_1/`, result: undefined },
	{ name: "getPublicKey", call: (api) => api.getPublicKey(), answer: "PEM", method: "GET", url: `${BASE}/public_key/`, result: "PEM" },
	{
		name: "getBalance",
		call: (api) => api.getBalance({ currency: "MYR" }),
		answer: BALANCES,
		method: "GET",
		url: `${BASE}/account/json/balance/?currency=MYR`,
		result: BALANCES,
	},
	{
		name: "getTurnover",
		call: (api) => api.getTurnover({ from: 1, to: 2 }),
		answer: TURNOVER,
		method: "GET",
		url: `${BASE}/account/json/turnover/?from=1&to=2`,
		result: TURNOVER,
	},
	{
		name: "createCompanyStatement",
		call: (api) => api.createCompanyStatement({ from: 1, to: 2 }),
		answer: STATEMENT,
		method: "POST",
		url: `${BASE}/company_statements/?from=1&to=2`,
		result: STATEMENT,
	},
	{
		name: "getCompanyStatement",
		call: (api) => api.getCompanyStatement("st_1"),
		answer: STATEMENT,
		method: "GET",
		url: `${BASE}/company_statements/st_1/`,
		result: STATEMENT,
	},
	{
		name: "cancelCompanyStatement",
		call: (api) => api.cancelCompanyStatement("st_1"),
		answer: STATEMENT,
		method: "POST",
		url: `${BASE}/company_statements/st_1/cancel/`,
		result: STATEMENT,
	},
];

describe("ChipCollectApi", () => {
	it.each(CASES)("$name sends $method $url and reads the answer", async ({ call, answer, method, url, body, result }) => {
		const script = scriptedHttpClient([{ kind: "response", status: 200, body: JSON.stringify(answer) }]);
		const client = new ChipClient(OPTIONS, script.layer);
		await expect(client.run(call)).resolves.toStrictEqual(result);
		const [sent] = script.requests;
		expect({ method: sent?.method, url: sent?.url }).toStrictEqual({ method, url });
		expect(sent?.body === null || sent?.body === undefined ? undefined : parseJsonBody(sent.body)).toStrictEqual(body);
		expect(sent?.headers.authorization).toBe("Bearer secret");
		await client.dispose();
	});

	it("covers every operation the API class offers", () => {
		const offered = Object.getOwnPropertyNames(Object.getPrototypeOf(new ChipClient(OPTIONS).api)).filter((name) => name !== "constructor");
		expect(CASES.map((operation) => operation.name).sort()).toStrictEqual(offered.sort());
	});

	it("captures and refunds the whole amount without a body", async () => {
		const script = scriptedHttpClient([jsonAnswer(PURCHASE), jsonAnswer({ id: "pay_1" }), jsonAnswer(PURCHASE)]);
		const client = new ChipClient(OPTIONS, script.layer);
		await client.run((api) => api.capturePurchase("pur_1"));
		await client.run((api) => api.refundPurchase("pur_1"));
		await client.run((api) => api.markPurchaseAsPaid("pur_1"));
		expect(script.requests.map((request) => request.body)).toStrictEqual([null, null, null]);
	});

	it("reads a refund record with its exported schema, and fills the call policy defaults", () => {
		expect(ChipPaymentSchema.parse({ id: "pay_1", status: "success", payment: { amount: 500, currency: "MYR" } })).toMatchObject({ payment: { amount: 500 } });
		const options = ChipOptionsSchema.parse({ secretKey: "k", brandId: "b", publicKeyPem: "p" });
		expect(chipCollectEndpoint(options)).toStrictEqual({ baseUrl: BASE, headers: { authorization: "Bearer k", accept: "application/json" } });
	});
});
