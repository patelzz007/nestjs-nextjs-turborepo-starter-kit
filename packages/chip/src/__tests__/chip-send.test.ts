import { generateKeyPairSync, sign } from "node:crypto";

import { jsonAnswer, scriptedHttpClient } from "@kit/effect/testing";
import { parseJsonBody } from "@kit/payment-gateway";
import { inboundWebhookRequest, VALID_SIGNATURE } from "@kit/signature";
import { Effect } from "effect";
import { describe, expect, it } from "vitest";

import {
	CHIP_SEND_BASE_URLS,
	chipSendEndpoint,
	ChipSendClient,
	ChipSendOptionsSchema,
	chipSendSignatureHeaders,
	chipSendVerifier,
	type ChipSendApi,
	type ChipSendProgram,
} from "../index";

const OPTIONS = { apiKey: "api-key", apiSecret: "api-secret", sandbox: true, retry: { attempts: 0, baseDelayMs: 1 } };
const BASE = CHIP_SEND_BASE_URLS.sandbox;
/** A fixed clock: 2026-12-04T00:00:00.500Z, so the epoch header is a known whole second. */
const NOW_MS = 1_796_342_400_500;
const EPOCH = "1796342400";
const ACCOUNT = { id: 1, status: "active", currency: "MYR", current_balance: "100.00" };
const LIMIT = { id: 2, amount: "1000.00", status: "pending", approvals_required: 2, approvals_received: 0 };
const BANK_ACCOUNT = { id: 3, status: "verified", account_number: "157380112229", bank_code: "MBBEMYKL", name: "AHMAD RAZALI", reference: "VENDOR-1" };
const INSTRUCTION = {
	id: 4,
	bank_account_id: 3,
	amount: "100.00",
	state: "received",
	email: "finance@example.com",
	description: "Invoice 1",
	reference: "INV-1",
	send_recipient_receipt: true,
};
const GROUP = { id: 5, name: "Suppliers" };
const WEBHOOK = { id: 6, name: "payouts", callback_url: "https://api.example.com/chip-send", event_hooks: ["send_instruction.completed"], public_key: "pem" };
const PAGE = (item: object): object => ({ results: [item], meta: { pagination: { current_page: 1, next_page: 2, total_count: 3 } } });
const PAGED = (item: object): object => ({ results: [item], nextPage: 2, totalCount: 3 });
const SUCCESS = { message: "success", data: {} };

/** An acknowledged operation's program, answering `undefined` so it fits the table's one call type. */
const acknowledged = (program: ChipSendProgram<void>): ChipSendProgram<undefined> => Effect.as(program, undefined);

/** One operation: what it is called with, what CHIP answers, and the request it must send. */
interface OperationCase {
	readonly name: string;
	readonly call: (api: ChipSendApi) => ChipSendProgram<object | undefined>;
	readonly answer: object;
	readonly method: string;
	readonly url: string;
	readonly body?: object;
	readonly result: object | undefined;
}

const CASES: readonly OperationCase[] = [
	{
		name: "listAccounts",
		call: (api) => api.listAccounts(),
		answer: { results: [ACCOUNT] },
		method: "GET",
		url: `${BASE}/send/accounts`,
		result: { results: [ACCOUNT], nextPage: null, totalCount: null },
	},
	{ name: "listSendLimits", call: (api) => api.listSendLimits({ page: 1 }), answer: PAGE(LIMIT), method: "GET", url: `${BASE}/send/send_limits?page=1`, result: PAGED(LIMIT) },
	{
		name: "createSendLimit",
		call: (api) => api.createSendLimit("1000.00"),
		answer: LIMIT,
		method: "POST",
		url: `${BASE}/send/send_limits`,
		body: { amount: "1000.00" },
		result: LIMIT,
	},
	{ name: "getSendLimit", call: (api) => api.getSendLimit(2), answer: LIMIT, method: "GET", url: `${BASE}/send/send_limits/2`, result: LIMIT },
	{
		name: "resendApprovalRequests",
		call: (api) => api.resendApprovalRequests(2),
		answer: SUCCESS,
		method: "POST",
		url: `${BASE}/send/send_limits/2/resend_approval_requests`,
		result: { message: "success" },
	},
	{
		name: "listBankAccounts",
		call: (api) => api.listBankAccounts(),
		answer: PAGE(BANK_ACCOUNT),
		method: "GET",
		url: `${BASE}/send/bank_accounts`,
		result: PAGED(BANK_ACCOUNT),
	},
	{
		name: "createBankAccount",
		call: (api) => api.createBankAccount({ account_number: "157380112229", bank_code: "MBBEMYKL", name: "Ahmad Razali", reference: "VENDOR-1" }),
		answer: BANK_ACCOUNT,
		method: "POST",
		url: `${BASE}/send/bank_accounts`,
		body: { account_number: "157380112229", bank_code: "MBBEMYKL", name: "Ahmad Razali", reference: "VENDOR-1" },
		result: BANK_ACCOUNT,
	},
	{ name: "getBankAccount", call: (api) => api.getBankAccount(3), answer: BANK_ACCOUNT, method: "GET", url: `${BASE}/send/bank_accounts/3`, result: BANK_ACCOUNT },
	{ name: "deleteBankAccount", call: (api) => acknowledged(api.deleteBankAccount(3)), answer: {}, method: "DELETE", url: `${BASE}/send/bank_accounts/3`, result: undefined },
	{
		name: "resendBankAccountWebhook",
		call: (api) => api.resendBankAccountWebhook(3),
		answer: SUCCESS,
		method: "POST",
		url: `${BASE}/send/bank_accounts/3/resend_webhook_event`,
		result: { message: "success" },
	},
	{
		name: "listSendInstructions",
		call: (api) => api.listSendInstructions(),
		answer: PAGE(INSTRUCTION),
		method: "GET",
		url: `${BASE}/send/send_instructions`,
		result: PAGED(INSTRUCTION),
	},
	{
		name: "createSendInstruction",
		call: (api) => api.createSendInstruction({ bank_account_id: 3, amount: "100.00", email: "finance@example.com", description: "Invoice 1", reference: "INV-1" }),
		answer: INSTRUCTION,
		method: "POST",
		url: `${BASE}/send/send_instructions`,
		body: { bank_account_id: 3, amount: "100.00", email: "finance@example.com", description: "Invoice 1", reference: "INV-1" },
		result: INSTRUCTION,
	},
	{ name: "getSendInstruction", call: (api) => api.getSendInstruction(4), answer: INSTRUCTION, method: "GET", url: `${BASE}/send/send_instructions/4`, result: INSTRUCTION },
	{
		name: "deleteSendInstruction",
		call: (api) => api.deleteSendInstruction(4),
		answer: { ...INSTRUCTION, state: "deleted" },
		method: "DELETE",
		url: `${BASE}/send/send_instructions/4`,
		result: { ...INSTRUCTION, state: "deleted" },
	},
	{
		name: "resendSendInstructionWebhook",
		call: (api) => api.resendSendInstructionWebhook(4),
		answer: SUCCESS,
		method: "POST",
		url: `${BASE}/send/send_instructions/4/resend_webhook_event`,
		result: { message: "success" },
	},
	{ name: "listGroups", call: (api) => api.listGroups(), answer: PAGE(GROUP), method: "GET", url: `${BASE}/send/groups`, result: PAGED(GROUP) },
	{ name: "createGroup", call: (api) => api.createGroup("Suppliers"), answer: GROUP, method: "POST", url: `${BASE}/send/groups`, body: { name: "Suppliers" }, result: GROUP },
	{ name: "getGroup", call: (api) => api.getGroup(5), answer: GROUP, method: "GET", url: `${BASE}/send/groups/5`, result: GROUP },
	{
		name: "renameGroup",
		call: (api) => api.renameGroup(5, "Vendors"),
		answer: GROUP,
		method: "PATCH",
		url: `${BASE}/send/groups/5`,
		body: { name: "Vendors" },
		result: GROUP,
	},
	{ name: "deleteGroup", call: (api) => acknowledged(api.deleteGroup(5)), answer: {}, method: "DELETE", url: `${BASE}/send/groups/5`, result: undefined },
	{ name: "listWebhooks", call: (api) => api.listWebhooks(), answer: PAGE(WEBHOOK), method: "GET", url: `${BASE}/send/webhooks`, result: PAGED(WEBHOOK) },
	{
		name: "createWebhook",
		call: (api) => api.createWebhook({ name: "payouts", callback_url: WEBHOOK.callback_url, event_hooks: WEBHOOK.event_hooks }),
		answer: WEBHOOK,
		method: "POST",
		url: `${BASE}/send/webhooks`,
		body: { name: "payouts", callback_url: WEBHOOK.callback_url, event_hooks: WEBHOOK.event_hooks },
		result: WEBHOOK,
	},
	{ name: "getWebhook", call: (api) => api.getWebhook(6), answer: WEBHOOK, method: "GET", url: `${BASE}/send/webhooks/6`, result: WEBHOOK },
	{
		name: "updateWebhook",
		call: (api) => api.updateWebhook(6, { name: "payouts", callback_url: WEBHOOK.callback_url, event_hooks: ["bank_account.verified"] }),
		answer: WEBHOOK,
		method: "PATCH",
		url: `${BASE}/send/webhooks/6`,
		body: { name: "payouts", callback_url: WEBHOOK.callback_url, event_hooks: ["bank_account.verified"] },
		result: WEBHOOK,
	},
	{ name: "deleteWebhook", call: (api) => acknowledged(api.deleteWebhook(6)), answer: {}, method: "DELETE", url: `${BASE}/send/webhooks/6`, result: undefined },
];

describe("chipSendSignatureHeaders", () => {
	it("matches CHIP's documented example checksum (docs.chip-in.asia, CHIP Send introduction, read 2026-12-04)", () => {
		const headers = chipSendSignatureHeaders("e0645c9e-fcf2-4f29-a327-202f7ed3d969", "a118729e-4243-4145-83b3-0b8cb213fe8e", 1_689_826_456_999);
		expect(headers).toStrictEqual({
			epoch: "1689826456",
			checksum: "45bee62dba8087ab1e7e767d92f8d6e26f8bd19ee5fd2fef6386bb9425976498a86ffdbddb7a49919998e993c20626196ea652320f438a9528d2b8c9d19ec266",
		});
	});
});

describe("ChipSendApi", () => {
	it.each(CASES)("$name sends $method $url, signed, and reads the answer", async ({ call, answer, method, url, body, result }) => {
		const script = scriptedHttpClient([jsonAnswer(answer)]);
		const client = new ChipSendClient(OPTIONS, script.layer, () => NOW_MS);
		await expect(client.run(call)).resolves.toStrictEqual(result);
		const [sent] = script.requests;
		expect({ method: sent?.method, url: sent?.url }).toStrictEqual({ method, url });
		expect(sent?.body === null || sent?.body === undefined ? undefined : parseJsonBody(sent.body)).toStrictEqual(body);
		expect(sent?.headers).toMatchObject({ authorization: "Bearer api-key", ...chipSendSignatureHeaders("api-key", "api-secret", NOW_MS), epoch: EPOCH });
		await client.dispose();
	});

	it("covers every operation the API class offers", () => {
		const offered = Object.getOwnPropertyNames(Object.getPrototypeOf(new ChipSendClient(OPTIONS).api)).filter((name) => name !== "constructor");
		expect(CASES.map((operation) => operation.name).sort()).toStrictEqual(offered.sort());
	});

	it("signs each request with the time it is sent, a retry included", async () => {
		const times = [NOW_MS, NOW_MS + 31_000];
		const script = scriptedHttpClient([jsonAnswer({}, 503), jsonAnswer(GROUP)]);
		const client = new ChipSendClient({ ...OPTIONS, retry: { attempts: 1, baseDelayMs: 1 } }, script.layer, () => times.shift() ?? 0);
		await expect(client.run((api) => api.getGroup(5))).resolves.toStrictEqual(GROUP);
		expect(script.requests.map((request) => request.headers.epoch)).toStrictEqual([EPOCH, "1796342431"]);
		await client.dispose();
	});

	it("uses the production host unless sandboxed, and fills the call policy defaults", () => {
		const options = ChipSendOptionsSchema.parse({ apiKey: "k", apiSecret: "s", sandbox: false });
		expect(chipSendEndpoint(options).baseUrl).toBe(CHIP_SEND_BASE_URLS.production);
		expect(options.retry.attempts).toBeGreaterThan(0);
	});
});

describe("chipSendVerifier", () => {
	it("accepts a Send webhook signed RSA-SHA512 with the webhook's key, and refuses SHA-256", () => {
		const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
		const pem = publicKey.export({ type: "spki", format: "pem" });
		const body = Buffer.from('{"event":"send_instruction.completed"}');
		const verifier = chipSendVerifier(pem);
		expect(verifier.verify(inboundWebhookRequest(body, { "x-signature": sign("sha512", body, privateKey).toString("base64") }))).toStrictEqual(VALID_SIGNATURE);
		expect(verifier.verify(inboundWebhookRequest(body, { "x-signature": sign("sha256", body, privateKey).toString("base64") })).verdict).toBe("INVALID");
	});
});
