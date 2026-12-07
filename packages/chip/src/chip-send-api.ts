import { VendorApi, withJsonBody, withQuery, type VendorCallError, type VendorCallOptions } from "@kit/effect";
import type { Effect } from "effect";
import { HttpClientRequest, type HttpClient } from "effect/http";
import { z } from "zod";

import {
	ChipBankAccountSchema,
	ChipSendAccountSchema,
	ChipSendGroupSchema,
	ChipSendInstructionSchema,
	ChipSendLimitSchema,
	chipSendPageOf,
	ChipSendWebhookSchema,
	type ChipBankAccount,
	type ChipBankAccountInput,
	type ChipSendAccount,
	type ChipSendGroup,
	type ChipSendInstruction,
	type ChipSendInstructionInput,
	type ChipSendLimit,
	type ChipSendPage,
	type ChipSendPageQuery,
	type ChipSendWebhook,
	type ChipSendWebhookInput,
} from "./chip-schemas";

/** A CHIP Send program: it needs the HTTP client the Send layer provides, and fails with a vendor error. */
export type ChipSendProgram<TValue> = Effect.Effect<TValue, VendorCallError, HttpClient.HttpClient>;

/** The vendor name CHIP Send calls are logged and reported under. */
const VENDOR = "chip-send";
const DELETE = HttpClientRequest.make("DELETE");
/** The acknowledgement of a resend operation. */
const SuccessSchema = z.object({ message: z.string() });
export type ChipSendSuccess = z.output<typeof SuccessSchema>;

/**
 * Every CHIP Send operation (payouts), as Effect programs: accounts, send limits (budget allocations) and their
 * approval reminders, recipient bank accounts, send instructions (sending money), groups, and webhooks. The Bearer key,
 * and the `epoch`/`checksum` pair recomputed for every request, come from the Send layer.
 *
 * **How to use:** `send.run((api) => api.createSendInstruction({ bank_account_id, amount: "100.00", email, description, reference }))`
 * ({@link ChipSendClient}).
 * **Where to use:** vendor payouts, refunds by bank transfer, payroll.
 * **Design:** SRP — one method per documented operation, each only shaping its request; Inheritance — sending, policy
 * and parsing come from `VendorApi` (DRY); DIP — needs `HttpClient` from context.
 */
export class ChipSendApi extends VendorApi {
	/**
	 * Keeps the call policy.
	 *
	 * **How to use:** `new ChipSendApi(options)`.
	 * **Where to use:** {@link ChipSendClient} builds it.
	 * **Design:** DIP — the policy is injected.
	 */
	public constructor(policy: VendorCallOptions) {
		super(VENDOR, policy);
	}

	/**
	 * The Send accounts and their balances. `GET /send/accounts`.
	 *
	 * **How to use:** `api.listAccounts()`.
	 * **Where to use:** checking the balance before sending.
	 * **Design:** SRP — shapes one request.
	 */
	public listAccounts(): ChipSendProgram<ChipSendPage<ChipSendAccount>> {
		return this.json("listAccounts", HttpClientRequest.get("/send/accounts"), chipSendPageOf(ChipSendAccountSchema));
	}

	/**
	 * Lists budget allocations. `GET /send/send_limits`.
	 *
	 * **How to use:** `api.listSendLimits({ page: 1 })`.
	 * **Where to use:** finance views.
	 * **Design:** SRP — shapes one request.
	 */
	public listSendLimits(query: ChipSendPageQuery = {}): ChipSendProgram<ChipSendPage<ChipSendLimit>> {
		return this.json("listSendLimits", withQuery(HttpClientRequest.get("/send/send_limits"), query), chipSendPageOf(ChipSendLimitSchema));
	}

	/**
	 * Asks to convert collected money into Send balance (approvers get an email). `POST /send/send_limits`.
	 *
	 * **How to use:** `api.createSendLimit("1000.00")`.
	 * **Where to use:** topping up the payout balance.
	 * **Design:** SRP — shapes one request.
	 */
	public createSendLimit(amount: string): ChipSendProgram<ChipSendLimit> {
		return this.json("createSendLimit", withJsonBody(HttpClientRequest.post("/send/send_limits"), { amount }), ChipSendLimitSchema);
	}

	/**
	 * Reads one budget allocation. `GET /send/send_limits/{id}`.
	 *
	 * **How to use:** `api.getSendLimit(id)`.
	 * **Where to use:** following an approval.
	 * **Design:** SRP — shapes one request.
	 */
	public getSendLimit(id: number): ChipSendProgram<ChipSendLimit> {
		return this.json("getSendLimit", HttpClientRequest.get(`/send/send_limits/${String(id)}`), ChipSendLimitSchema);
	}

	/**
	 * Emails the approvers of a budget allocation again. `POST /send/send_limits/{id}/resend_approval_requests`.
	 *
	 * **How to use:** `api.resendApprovalRequests(id)`.
	 * **Where to use:** a stuck approval.
	 * **Design:** SRP — shapes one request.
	 */
	public resendApprovalRequests(id: number): ChipSendProgram<ChipSendSuccess> {
		return this.json("resendApprovalRequests", HttpClientRequest.post(`/send/send_limits/${String(id)}/resend_approval_requests`), SuccessSchema);
	}

	/**
	 * Lists recipient bank accounts. `GET /send/bank_accounts`.
	 *
	 * **How to use:** `api.listBankAccounts()`.
	 * **Where to use:** recipient pickers.
	 * **Design:** SRP — shapes one request.
	 */
	public listBankAccounts(query: ChipSendPageQuery = {}): ChipSendProgram<ChipSendPage<ChipBankAccount>> {
		return this.json("listBankAccounts", withQuery(HttpClientRequest.get("/send/bank_accounts"), query), chipSendPageOf(ChipBankAccountSchema));
	}

	/**
	 * Registers a recipient bank account (CHIP verifies it). `POST /send/bank_accounts`.
	 *
	 * **How to use:** `api.createBankAccount({ account_number, bank_code: "MBBEMYKL", name, reference })`.
	 * **Where to use:** onboarding a payee.
	 * **Design:** SRP — shapes one request.
	 */
	public createBankAccount(input: ChipBankAccountInput): ChipSendProgram<ChipBankAccount> {
		return this.json("createBankAccount", withJsonBody(HttpClientRequest.post("/send/bank_accounts"), input), ChipBankAccountSchema);
	}

	/**
	 * Reads one recipient bank account. `GET /send/bank_accounts/{id}`.
	 *
	 * **How to use:** `api.getBankAccount(id)`.
	 * **Where to use:** checking verification before paying.
	 * **Design:** SRP — shapes one request.
	 */
	public getBankAccount(id: number): ChipSendProgram<ChipBankAccount> {
		return this.json("getBankAccount", HttpClientRequest.get(`/send/bank_accounts/${String(id)}`), ChipBankAccountSchema);
	}

	/**
	 * Removes a recipient bank account. `DELETE /send/bank_accounts/{id}`.
	 *
	 * **How to use:** `api.deleteBankAccount(id)`.
	 * **Where to use:** offboarding a payee.
	 * **Design:** SRP — shapes one request; nothing to read back.
	 */
	public deleteBankAccount(id: number): ChipSendProgram<void> {
		return this.acknowledged("deleteBankAccount", DELETE(`/send/bank_accounts/${String(id)}`));
	}

	/**
	 * Sends a bank account's webhook event again. `POST /send/bank_accounts/{id}/resend_webhook_event`.
	 *
	 * **How to use:** `api.resendBankAccountWebhook(id)`.
	 * **Where to use:** recovering a missed delivery.
	 * **Design:** SRP — shapes one request.
	 */
	public resendBankAccountWebhook(id: number): ChipSendProgram<ChipSendSuccess> {
		return this.json("resendBankAccountWebhook", HttpClientRequest.post(`/send/bank_accounts/${String(id)}/resend_webhook_event`), SuccessSchema);
	}

	/**
	 * Lists send instructions (cached by CHIP for an hour). `GET /send/send_instructions`.
	 *
	 * **How to use:** `api.listSendInstructions()`.
	 * **Where to use:** payout history.
	 * **Design:** SRP — shapes one request.
	 */
	public listSendInstructions(query: ChipSendPageQuery = {}): ChipSendProgram<ChipSendPage<ChipSendInstruction>> {
		return this.json("listSendInstructions", withQuery(HttpClientRequest.get("/send/send_instructions"), query), chipSendPageOf(ChipSendInstructionSchema));
	}

	/**
	 * Sends money to a verified recipient bank account. `POST /send/send_instructions`.
	 *
	 * **How to use:** `api.createSendInstruction({ bank_account_id, amount: minorToDecimal(10000), email, description, reference })`.
	 * **Where to use:** payouts; `reference` is the product's own id for the payout.
	 * **Design:** SRP — shapes one request.
	 */
	public createSendInstruction(input: ChipSendInstructionInput): ChipSendProgram<ChipSendInstruction> {
		return this.json("createSendInstruction", withJsonBody(HttpClientRequest.post("/send/send_instructions"), input), ChipSendInstructionSchema);
	}

	/**
	 * Reads one send instruction. `GET /send/send_instructions/{id}`.
	 *
	 * **How to use:** `api.getSendInstruction(id)`.
	 * **Where to use:** payout status.
	 * **Design:** SRP — shapes one request.
	 */
	public getSendInstruction(id: number): ChipSendProgram<ChipSendInstruction> {
		return this.json("getSendInstruction", HttpClientRequest.get(`/send/send_instructions/${String(id)}`), ChipSendInstructionSchema);
	}

	/**
	 * Deletes a send instruction CHIP has not processed yet. `DELETE /send/send_instructions/{id}`.
	 *
	 * **How to use:** `api.deleteSendInstruction(id)`.
	 * **Where to use:** cancelling a payout in time.
	 * **Design:** SRP — shapes one request.
	 */
	public deleteSendInstruction(id: number): ChipSendProgram<ChipSendInstruction> {
		return this.json("deleteSendInstruction", DELETE(`/send/send_instructions/${String(id)}`), ChipSendInstructionSchema);
	}

	/**
	 * Sends a send instruction's webhook event again. `POST /send/send_instructions/{id}/resend_webhook_event`.
	 *
	 * **How to use:** `api.resendSendInstructionWebhook(id)`.
	 * **Where to use:** recovering a missed delivery.
	 * **Design:** SRP — shapes one request.
	 */
	public resendSendInstructionWebhook(id: number): ChipSendProgram<ChipSendSuccess> {
		return this.json("resendSendInstructionWebhook", HttpClientRequest.post(`/send/send_instructions/${String(id)}/resend_webhook_event`), SuccessSchema);
	}

	/**
	 * Lists groups of company bank accounts. `GET /send/groups`.
	 *
	 * **How to use:** `api.listGroups()`.
	 * **Where to use:** organising recipients.
	 * **Design:** SRP — shapes one request.
	 */
	public listGroups(query: ChipSendPageQuery = {}): ChipSendProgram<ChipSendPage<ChipSendGroup>> {
		return this.json("listGroups", withQuery(HttpClientRequest.get("/send/groups"), query), chipSendPageOf(ChipSendGroupSchema));
	}

	/**
	 * Creates a group. `POST /send/groups`.
	 *
	 * **How to use:** `api.createGroup("Suppliers")`.
	 * **Where to use:** organising recipients.
	 * **Design:** SRP — shapes one request.
	 */
	public createGroup(name: string): ChipSendProgram<ChipSendGroup> {
		return this.json("createGroup", withJsonBody(HttpClientRequest.post("/send/groups"), { name }), ChipSendGroupSchema);
	}

	/**
	 * Reads one group. `GET /send/groups/{id}`.
	 *
	 * **How to use:** `api.getGroup(id)`.
	 * **Where to use:** group detail views.
	 * **Design:** SRP — shapes one request.
	 */
	public getGroup(id: number): ChipSendProgram<ChipSendGroup> {
		return this.json("getGroup", HttpClientRequest.get(`/send/groups/${String(id)}`), ChipSendGroupSchema);
	}

	/**
	 * Renames a group. `PATCH /send/groups/{id}`.
	 *
	 * **How to use:** `api.renameGroup(id, "Vendors")`.
	 * **Where to use:** group edits.
	 * **Design:** SRP — shapes one request.
	 */
	public renameGroup(id: number, name: string): ChipSendProgram<ChipSendGroup> {
		return this.json("renameGroup", withJsonBody(HttpClientRequest.patch(`/send/groups/${String(id)}`), { name }), ChipSendGroupSchema);
	}

	/**
	 * Deletes a group. `DELETE /send/groups/{id}`.
	 *
	 * **How to use:** `api.deleteGroup(id)`.
	 * **Where to use:** group clean-up.
	 * **Design:** SRP — shapes one request; nothing to read back.
	 */
	public deleteGroup(id: number): ChipSendProgram<void> {
		return this.acknowledged("deleteGroup", DELETE(`/send/groups/${String(id)}`));
	}

	/**
	 * Lists Send webhooks. `GET /send/webhooks`.
	 *
	 * **How to use:** `api.listWebhooks()`.
	 * **Where to use:** checking a deployment's registration.
	 * **Design:** SRP — shapes one request.
	 */
	public listWebhooks(query: ChipSendPageQuery = {}): ChipSendProgram<ChipSendPage<ChipSendWebhook>> {
		return this.json("listWebhooks", withQuery(HttpClientRequest.get("/send/webhooks"), query), chipSendPageOf(ChipSendWebhookSchema));
	}

	/**
	 * Registers a Send webhook; keep its `public_key` to verify deliveries (RSA-SHA512). `POST /send/webhooks`.
	 *
	 * **How to use:** `api.createWebhook({ name, callback_url, event_hooks: ["send_instruction.completed"] })`.
	 * **Where to use:** deployment set-up.
	 * **Design:** SRP — shapes one request.
	 */
	public createWebhook(input: ChipSendWebhookInput): ChipSendProgram<ChipSendWebhook> {
		return this.json("createWebhook", withJsonBody(HttpClientRequest.post("/send/webhooks"), input), ChipSendWebhookSchema);
	}

	/**
	 * Reads one Send webhook (its `public_key` included). `GET /send/webhooks/{id}`.
	 *
	 * **How to use:** `api.getWebhook(id)`.
	 * **Where to use:** loading the key that verifies its deliveries.
	 * **Design:** SRP — shapes one request.
	 */
	public getWebhook(id: number): ChipSendProgram<ChipSendWebhook> {
		return this.json("getWebhook", HttpClientRequest.get(`/send/webhooks/${String(id)}`), ChipSendWebhookSchema);
	}

	/**
	 * Changes a Send webhook. `PATCH /send/webhooks/{id}`.
	 *
	 * **How to use:** `api.updateWebhook(id, { name, callback_url, event_hooks })`.
	 * **Where to use:** moving a deployment.
	 * **Design:** SRP — shapes one request.
	 */
	public updateWebhook(id: number, input: ChipSendWebhookInput): ChipSendProgram<ChipSendWebhook> {
		return this.json("updateWebhook", withJsonBody(HttpClientRequest.patch(`/send/webhooks/${String(id)}`), input), ChipSendWebhookSchema);
	}

	/**
	 * Removes a Send webhook. `DELETE /send/webhooks/{id}`.
	 *
	 * **How to use:** `api.deleteWebhook(id)`.
	 * **Where to use:** tearing a deployment down.
	 * **Design:** SRP — shapes one request; nothing to read back.
	 */
	public deleteWebhook(id: number): ChipSendProgram<void> {
		return this.acknowledged("deleteWebhook", DELETE(`/send/webhooks/${String(id)}`));
	}
}
