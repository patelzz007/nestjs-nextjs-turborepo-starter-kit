import { jsonAnswer, scriptedHttpClient } from "@kit/effect/testing";
import { parseJsonBody } from "@kit/payment-gateway";
import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import { BILLPLZ_BASE_URLS, BILLPLZ_COMPANY_ACCOUNT_FIELD, BillplzClient, billplzEndpoint, BillplzOptionsSchema, type BillplzApi, type BillplzProgram } from "../index";

const OPTIONS = { apiKey: "api-key", collectionId: "col_1", xSignatureKey: "x", sandbox: true, retry: { attempts: 0, baseDelayMs: 1 } };
const BASE = BILLPLZ_BASE_URLS.sandbox;
const SPLIT = { email: "partner@example.com", fixed_cut: 100, stack_order: 0 };
const COLLECTION = { id: "col_1", title: "Tuition", status: "active", split_header: false, split_payments: [SPLIT] };
const OPEN_COLLECTION = { id: "oc_1", title: "Donations", description: "Give", fixed_amount: false, url: "https://www.billplz-sandbox.com/oc_1", status: "active" };
const BILL = { id: "bill_1", collection_id: "col_1", paid: false, state: "due", amount: 1_500, url: "https://www.billplz-sandbox.com/bills/bill_1" };
const TRANSACTIONS = { bill_id: "bill_1", transactions: [{ id: "t1", status: "failed", completed_at: null, payment_channel: "FPX" }], page: 1 };
const METHODS = { payment_methods: [{ code: "fpx", name: "Online Banking", active: true }] };
const BANK_ACCOUNT = {
	name: "SARA",
	id_no: "91234567890",
	acc_no: "999988887777",
	code: "MBBEMYKL",
	[BILLPLZ_COMPANY_ACCOUNT_FIELD]: false,
	status: "verified",
	processed_at: null,
	reject_desc: null,
};
const PAYOUT_COLLECTION = { id: "pc_1", title: "Vendors", mass_payment_instructions_count: 0, paid_amount: 0, status: "active" };
const PAYOUT = {
	id: "po_1",
	mass_payment_instruction_collection_id: "pc_1",
	bank_code: "MBBEMYKL",
	bank_account_number: "999988887777",
	identity_number: "91234567890",
	name: "Sara",
	description: "Invoice 7",
	email: null,
	status: "processing",
	total: 5_000,
	reference_id: "inv-7",
};
const PAYOUT_INPUT = {
	mass_payment_instruction_collection_id: "pc_1",
	bank_code: "MBBEMYKL",
	bank_account_number: "999988887777",
	identity_number: "91234567890",
	name: "Sara",
	description: "Invoice 7",
	total: 5_000,
	reference_id: "inv-7",
};
const CARD = { id: "card_1", status: "pending", token: "tok_1", card_number: null, authentication_redirect_url: "https://3ds.example.com" };
const CHARGE = { status: "success", amount: 1_500, reference_id: "ref", preauth_id: null };

/** An acknowledged operation's program, answering `undefined` so it fits the table's one call type. */
const acknowledged = (program: BillplzProgram<void>): BillplzProgram<undefined> => Effect.as(program, undefined);

/** One operation: what it is called with, what Billplz answers, and the request it must send. */
interface OperationCase {
	readonly name: string;
	readonly call: (api: BillplzApi) => BillplzProgram<object | undefined>;
	readonly answer: object;
	readonly method: string;
	readonly url: string;
	readonly body?: object;
	readonly result: object | undefined;
}

const CASES: readonly OperationCase[] = [
	{
		name: "createCollection",
		call: (api) => api.createCollection({ title: "Tuition", split_payments: [SPLIT] }),
		answer: COLLECTION,
		method: "POST",
		url: `${BASE}/v4/collections`,
		body: { title: "Tuition", split_payments: [SPLIT] },
		result: COLLECTION,
	},
	{ name: "getCollection", call: (api) => api.getCollection("col/1"), answer: COLLECTION, method: "GET", url: `${BASE}/v4/collections/col%2F1`, result: COLLECTION },
	{
		name: "listCollections",
		call: (api) => api.listCollections({ page: 2, status: "active" }),
		answer: { collections: [COLLECTION], page: 2 },
		method: "GET",
		url: `${BASE}/v4/collections?page=2&status=active`,
		result: { collections: [COLLECTION], page: 2 },
	},
	{
		name: "createOpenCollection",
		call: (api) => api.createOpenCollection({ title: "Donations", description: "Give", fixed_amount: false }),
		answer: OPEN_COLLECTION,
		method: "POST",
		url: `${BASE}/v4/open_collections`,
		body: { title: "Donations", description: "Give", fixed_amount: false },
		result: OPEN_COLLECTION,
	},
	{
		name: "getOpenCollection",
		call: (api) => api.getOpenCollection("oc_1"),
		answer: OPEN_COLLECTION,
		method: "GET",
		url: `${BASE}/v4/open_collections/oc_1`,
		result: OPEN_COLLECTION,
	},
	{
		name: "listOpenCollections",
		call: (api) => api.listOpenCollections(),
		answer: { open_collections: [OPEN_COLLECTION] },
		method: "GET",
		url: `${BASE}/v4/open_collections`,
		result: { open_collections: [OPEN_COLLECTION] },
	},
	{
		name: "activateCollection",
		call: (api) => acknowledged(api.activateCollection("col_1")),
		answer: {},
		method: "POST",
		url: `${BASE}/v3/collections/col_1/activate`,
		result: undefined,
	},
	{
		name: "deactivateCollection",
		call: (api) => acknowledged(api.deactivateCollection("col_1")),
		answer: {},
		method: "POST",
		url: `${BASE}/v3/collections/col_1/deactivate`,
		result: undefined,
	},
	{
		name: "getReceiptDelivery",
		call: (api) => api.getReceiptDelivery("col_1"),
		answer: { id: "col_1", customer_receipt_delivery: "global" },
		method: "GET",
		url: `${BASE}/v4/collections/col_1/customer_receipt_delivery`,
		result: { id: "col_1", customer_receipt_delivery: "global" },
	},
	{
		name: "setReceiptDelivery",
		call: (api) => acknowledged(api.setReceiptDelivery("col_1", "deactivate")),
		answer: {},
		method: "POST",
		url: `${BASE}/v4/collections/col_1/customer_receipt_delivery/deactivate`,
		result: undefined,
	},
	{
		name: "createBill",
		call: (api) =>
			api.createBill({ collection_id: "col_1", email: "a@example.com", name: "A", amount: 1_500, callback_url: "https://api.example.com/cb", description: "Order" }),
		answer: BILL,
		method: "POST",
		url: `${BASE}/v3/bills`,
		body: { collection_id: "col_1", email: "a@example.com", name: "A", amount: 1_500, callback_url: "https://api.example.com/cb", description: "Order" },
		result: BILL,
	},
	{ name: "getBill", call: (api) => api.getBill("bill_1"), answer: BILL, method: "GET", url: `${BASE}/v3/bills/bill_1`, result: BILL },
	{ name: "deleteBill", call: (api) => acknowledged(api.deleteBill("bill_1")), answer: {}, method: "DELETE", url: `${BASE}/v3/bills/bill_1`, result: undefined },
	{
		name: "listBillTransactions",
		call: (api) => api.listBillTransactions("bill_1", { status: "failed" }),
		answer: TRANSACTIONS,
		method: "GET",
		url: `${BASE}/v3/bills/bill_1/transactions?status=failed`,
		result: TRANSACTIONS,
	},
	{
		name: "listPaymentMethods",
		call: (api) => api.listPaymentMethods("col_1"),
		answer: METHODS,
		method: "GET",
		url: `${BASE}/v3/collections/col_1/payment_methods`,
		result: METHODS,
	},
	{
		name: "updatePaymentMethods",
		call: (api) => api.updatePaymentMethods("col_1", ["fpx", "boost"]),
		answer: METHODS,
		method: "PUT",
		url: `${BASE}/v3/collections/col_1/payment_methods`,
		body: { payment_methods: [{ code: "fpx" }, { code: "boost" }] },
		result: METHODS,
	},
	{
		name: "listFpxBanks",
		call: (api) => api.listFpxBanks(),
		answer: { banks: [{ name: "MB2U0227", active: true }] },
		method: "GET",
		url: `${BASE}/v3/fpx_banks`,
		result: { banks: [{ name: "MB2U0227", active: true }] },
	},
	{
		name: "listPaymentGateways",
		call: (api) => api.listPaymentGateways(),
		answer: { payment_gateways: [{ code: "BP-BST01", active: true, category: "boost" }] },
		method: "GET",
		url: `${BASE}/v4/payment_gateways`,
		result: { payment_gateways: [{ code: "BP-BST01", active: true, category: "boost" }] },
	},
	{
		name: "checkRegistration",
		call: (api) => api.checkRegistration("1234567890"),
		answer: { name: "verified" },
		method: "GET",
		url: `${BASE}/v3/check/bank_account_number/1234567890`,
		result: { name: "verified" },
	},
	{ name: "getWebhookRank", call: (api) => api.getWebhookRank(), answer: { rank: 0.5 }, method: "GET", url: `${BASE}/v4/webhook_rank`, result: { rank: 0.5 } },
	{
		name: "listBankAccounts",
		call: (api) => api.listBankAccounts(["1", "2"]),
		answer: { bank_verification_services: [BANK_ACCOUNT] },
		method: "GET",
		url: `${BASE}/v3/bank_verification_services?account_numbers%5B%5D=1&account_numbers%5B%5D=2`,
		result: { bank_verification_services: [BANK_ACCOUNT] },
	},
	{
		name: "getBankAccount",
		call: (api) => api.getBankAccount("999988887777"),
		answer: BANK_ACCOUNT,
		method: "GET",
		url: `${BASE}/v3/bank_verification_services/999988887777`,
		result: BANK_ACCOUNT,
	},
	{
		name: "createBankAccount",
		call: (api) => api.createBankAccount({ name: "SARA", id_no: "91234567890", acc_no: "999988887777", code: "MBBEMYKL" }),
		answer: BANK_ACCOUNT,
		method: "POST",
		url: `${BASE}/v3/bank_verification_services`,
		body: { name: "SARA", id_no: "91234567890", acc_no: "999988887777", code: "MBBEMYKL" },
		result: BANK_ACCOUNT,
	},
	{
		name: "createPayoutCollection",
		call: (api) => api.createPayoutCollection("Vendors"),
		answer: PAYOUT_COLLECTION,
		method: "POST",
		url: `${BASE}/v4/mass_payment_instruction_collections`,
		body: { title: "Vendors" },
		result: PAYOUT_COLLECTION,
	},
	{
		name: "getPayoutCollection",
		call: (api) => api.getPayoutCollection("pc_1"),
		answer: PAYOUT_COLLECTION,
		method: "GET",
		url: `${BASE}/v4/mass_payment_instruction_collections/pc_1`,
		result: PAYOUT_COLLECTION,
	},
	{
		name: "createPayout",
		call: (api) => api.createPayout(PAYOUT_INPUT),
		answer: PAYOUT,
		method: "POST",
		url: `${BASE}/v4/mass_payment_instructions`,
		body: PAYOUT_INPUT,
		result: PAYOUT,
	},
	{ name: "getPayout", call: (api) => api.getPayout("po_1"), answer: PAYOUT, method: "GET", url: `${BASE}/v4/mass_payment_instructions/po_1`, result: PAYOUT },
	{
		name: "createCard",
		call: (api) => api.createCard({ name: "A", email: "a@example.com", phone: "60123456789", callback_url: "https://api.example.com/cards" }),
		answer: CARD,
		method: "POST",
		url: `${BASE}/v4/cards`,
		body: { name: "A", email: "a@example.com", phone: "60123456789", callback_url: "https://api.example.com/cards" },
		result: CARD,
	},
	{
		name: "deleteCard",
		call: (api) => acknowledged(api.deleteCard("card_1", "tok_1")),
		answer: {},
		method: "DELETE",
		url: `${BASE}/v4/cards/card_1`,
		body: { token: "tok_1" },
		result: undefined,
	},
	{
		name: "chargeCard",
		call: (api) => api.chargeCard("bill_1", { card_id: "card_1", token: "tok_1" }),
		answer: CHARGE,
		method: "POST",
		url: `${BASE}/v4/bills/bill_1/charge`,
		body: { card_id: "card_1", token: "tok_1" },
		result: CHARGE,
	},
	{
		name: "preauthorizeCard",
		call: (api) => api.preauthorizeCard("bill_1", { card_id: "card_1", token: "tok_1" }),
		answer: { ...CHARGE, preauth_id: "pa_1" },
		method: "POST",
		url: `${BASE}/v4/bills/bill_1/preauth`,
		body: { card_id: "card_1", token: "tok_1" },
		result: { ...CHARGE, preauth_id: "pa_1" },
	},
	{
		name: "capturePreauthorization",
		call: (api) => api.capturePreauthorization("bill_1", { card_id: "card_1", token: "tok_1", preauth_id: "pa_1" }),
		answer: CHARGE,
		method: "POST",
		url: `${BASE}/v4/bills/bill_1/preauth_capture`,
		body: { card_id: "card_1", token: "tok_1", preauth_id: "pa_1" },
		result: CHARGE,
	},
	{
		name: "createOcbcCard",
		call: (api) => api.createOcbcCard({ card_number: "4111111111111111", expiry_month: "05", expiry_year: "29", cvv: "123", callback_url: "https://api.example.com/cards" }),
		answer: CARD,
		method: "POST",
		url: `${BASE}/v4/ocbc_cards`,
		body: { card_number: "4111111111111111", expiry_month: "05", expiry_year: "29", cvv: "123", callback_url: "https://api.example.com/cards" },
		result: CARD,
	},
	{
		name: "deleteOcbcCard",
		call: (api) => acknowledged(api.deleteOcbcCard("card_1", "tok_1")),
		answer: {},
		method: "DELETE",
		url: `${BASE}/v4/ocbc_cards/card_1`,
		body: { token: "tok_1" },
		result: undefined,
	},
	{
		name: "chargeOcbcCard",
		call: (api) => api.chargeOcbcCard("bill_1", { card_id: "card_1", token: "tok_1" }),
		answer: CHARGE,
		method: "POST",
		url: `${BASE}/v4/bills/bill_1/ocbc_charge`,
		body: { card_id: "card_1", token: "tok_1" },
		result: CHARGE,
	},
];

describe("BillplzApi", () => {
	it.each(CASES)("$name sends $method $url and reads the answer", async ({ call, answer, method, url, body, result }) => {
		const script = scriptedHttpClient([jsonAnswer(answer)]);
		const client = new BillplzClient(OPTIONS, script.layer);
		await expect(client.run(call)).resolves.toStrictEqual(result);
		const [sent] = script.requests;
		expect({ method: sent?.method, url: sent?.url }).toStrictEqual({ method, url });
		expect(sent?.body === null || sent?.body === undefined ? undefined : parseJsonBody(sent.body)).toStrictEqual(body);
		expect(sent?.headers.authorization).toBe(`Basic ${Buffer.from("api-key:").toString("base64")}`);
		await client.dispose();
	});

	it("covers every operation the API class offers", () => {
		const offered = Object.getOwnPropertyNames(Object.getPrototypeOf(new BillplzClient(OPTIONS).api)).filter((name) => name !== "constructor");
		expect(CASES.map((operation) => operation.name).sort()).toStrictEqual(offered.sort());
	});

	it("rejects a vendor failure as a VendorCallFailure naming Billplz and the operation", async () => {
		const client = new BillplzClient(OPTIONS, scriptedHttpClient([jsonAnswer({ error: { type: "RecordNotFound" } }, 404)]).layer);
		await expect(client.run((api) => api.getBill("missing"))).rejects.toMatchObject({
			code: "VENDOR_REJECTED",
			details: { vendor: "billplz", operation: "getBill", status: 404 },
		});
	});
});

describe("Billplz options", () => {
	it("fill the call policy defaults and pick the environment's host", () => {
		const options = BillplzOptionsSchema.parse({ apiKey: "k", collectionId: "c", xSignatureKey: "x", sandbox: false });
		expect(options.timeoutMs).toBeGreaterThan(0);
		expect(billplzEndpoint(options).baseUrl).toBe(BILLPLZ_BASE_URLS.production);
		expect(billplzEndpoint({ ...options, sandbox: true }).baseUrl).toBe(BILLPLZ_BASE_URLS.sandbox);
	});
});
