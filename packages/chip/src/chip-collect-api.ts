import { VendorApi, withJsonBody, withQuery, type VendorCallError, type VendorCallOptions } from "@kit/effect";
import type { Effect } from "effect";
import { HttpClientRequest, type HttpClient } from "effect/http";
import { z } from "zod";

import {
	ChipBalancesSchema,
	ChipClientSchema,
	ChipCompanyStatementSchema,
	chipPageOf,
	ChipPaymentMethodsSchema,
	ChipPurchaseSchema,
	ChipRecurringTokenSchema,
	ChipRefundAnswerSchema,
	ChipTurnoverSchema,
	ChipWebhookSchema,
	type ChipAccountQuery,
	type ChipBalances,
	type ChipClient,
	type ChipClientInput,
	type ChipClientQuery,
	type ChipCompanyStatement,
	type ChipPage,
	type ChipPaymentMethodQuery,
	type ChipPaymentMethods,
	type ChipPurchase,
	type ChipPurchaseInput,
	type ChipRecurringToken,
	type ChipRefundAnswer,
	type ChipStatementQuery,
	type ChipTurnover,
	type ChipWebhook,
	type ChipWebhookInput,
} from "./chip-schemas";

/** A CHIP program: it needs the HTTP client the kit's layer provides, and fails with a vendor error. */
export type ChipProgram<TValue> = Effect.Effect<TValue, VendorCallError, HttpClient.HttpClient>;

/** The vendor name CHIP Collect calls are logged and reported under. */
const VENDOR = "chip";
const DELETE = HttpClientRequest.make("DELETE");
const PATCH = HttpClientRequest.patch;
/** CHIP answers its public key as a JSON string holding the PEM. */
const PublicKeySchema = z.string().min(1);

/**
 * A path segment for an id: encoded, so an id can never change the path it is sent to.
 *
 * **Design:** SRP — one encoding rule for every operation (DRY).
 */
function segment(id: string): string {
	return encodeURIComponent(id);
}

/**
 * Every CHIP Collect operation the kit offers, as Effect programs (decision E1): purchases (create, read, cancel,
 * release, capture, charge a stored card, delete a stored card, refund, mark as paid, resend the invoice), payment
 * methods, clients and their stored cards, webhooks, the company public key, balance and turnover, and company
 * statements. Each runs under the kit's call policy; base URL and the Bearer key come from the layer.
 *
 * **How to use:** `client.run((api) => api.createPurchase({ … }))` ({@link ChipClient}), or `yield* api.getPurchase(id)`
 * in Effect code with the kit's layer provided.
 * **Where to use:** anything that takes payments with CHIP; {@link ChipPaymentGateway} is built on it.
 * **Design:** SRP — one method per documented operation, each only shaping its request; Inheritance — sending, policy
 * and parsing come from `VendorApi` (DRY); DIP — needs `HttpClient` from context, never a concrete client.
 */
export class ChipCollectApi extends VendorApi {
	/**
	 * Keeps the call policy.
	 *
	 * **How to use:** `new ChipCollectApi(options)`.
	 * **Where to use:** {@link ChipClient} builds it; Effect code may build its own.
	 * **Design:** DIP — the policy is injected.
	 */
	public constructor(policy: VendorCallOptions) {
		super(VENDOR, policy);
	}

	/**
	 * Creates a purchase (checkout, invoice or card-on-file charge). `POST /purchases/`.
	 *
	 * **How to use:** `api.createPurchase({ brand_id, client: { email }, purchase: { products: [{ name, price }] }, reference })`.
	 * **Where to use:** starting a checkout; send the payer to `checkout_url`.
	 * **Design:** SRP — shapes one request.
	 */
	public createPurchase(input: ChipPurchaseInput): ChipProgram<ChipPurchase> {
		return this.json("createPurchase", withJsonBody(HttpClientRequest.post("/purchases/"), input), ChipPurchaseSchema);
	}

	/**
	 * Reads one purchase. `GET /purchases/{id}/`.
	 *
	 * **How to use:** `api.getPurchase(id)`.
	 * **Where to use:** status checks and reconciliation.
	 * **Design:** SRP — shapes one request.
	 */
	public getPurchase(id: string): ChipProgram<ChipPurchase> {
		return this.json("getPurchase", HttpClientRequest.get(`/purchases/${segment(id)}/`), ChipPurchaseSchema);
	}

	/**
	 * Cancels an unpaid purchase. `POST /purchases/{id}/cancel/`.
	 *
	 * **How to use:** `api.cancelPurchase(id)`.
	 * **Where to use:** abandoning a checkout.
	 * **Design:** SRP — shapes one request.
	 */
	public cancelPurchase(id: string): ChipProgram<ChipPurchase> {
		return this.json("cancelPurchase", HttpClientRequest.post(`/purchases/${segment(id)}/cancel/`), ChipPurchaseSchema);
	}

	/**
	 * Releases the funds held by a pre-authorised purchase. `POST /purchases/{id}/release/`.
	 *
	 * **How to use:** `api.releasePurchase(id)`.
	 * **Where to use:** dropping a hold made with `skip_capture`.
	 * **Design:** SRP — shapes one request.
	 */
	public releasePurchase(id: string): ChipProgram<ChipPurchase> {
		return this.json("releasePurchase", HttpClientRequest.post(`/purchases/${segment(id)}/release/`), ChipPurchaseSchema);
	}

	/**
	 * Captures a pre-authorised purchase, fully or (with `amount`) partly. `POST /purchases/{id}/capture/`.
	 *
	 * **How to use:** `api.capturePurchase(id)` or `api.capturePurchase(id, 1500)`.
	 * **Where to use:** completing a hold.
	 * **Design:** SRP — shapes one request; no body when capturing the whole amount.
	 */
	public capturePurchase(id: string, amount: number | null = null): ChipProgram<ChipPurchase> {
		const request = HttpClientRequest.post(`/purchases/${segment(id)}/capture/`);
		return this.json("capturePurchase", amount === null ? request : withJsonBody(request, { amount }), ChipPurchaseSchema);
	}

	/**
	 * Pays a new purchase with a stored card (the token is the id of the purchase that saved it).
	 * `POST /purchases/{id}/charge/`.
	 *
	 * **How to use:** `api.chargePurchase(newPurchaseId, recurringToken)`.
	 * **Where to use:** subscriptions and one-click charges.
	 * **Design:** SRP — shapes one request.
	 */
	public chargePurchase(id: string, recurringToken: string): ChipProgram<ChipPurchase> {
		return this.json("chargePurchase", withJsonBody(HttpClientRequest.post(`/purchases/${segment(id)}/charge/`), { recurring_token: recurringToken }), ChipPurchaseSchema);
	}

	/**
	 * Forgets the card a purchase saved. `POST /purchases/{id}/delete_recurring_token/`.
	 *
	 * **How to use:** `api.deleteRecurringToken(initialPurchaseId)`.
	 * **Where to use:** a payer removing a saved card.
	 * **Design:** SRP — shapes one request.
	 */
	public deleteRecurringToken(id: string): ChipProgram<ChipPurchase> {
		return this.json("deleteRecurringToken", HttpClientRequest.post(`/purchases/${segment(id)}/delete_recurring_token/`), ChipPurchaseSchema);
	}

	/**
	 * Refunds a paid purchase, fully or (with `amount`) partly. `POST /purchases/{id}/refund/`.
	 *
	 * **How to use:** `api.refundPurchase(id, 500)`; a `pending_refund` status means the acquirer is still processing.
	 * **Where to use:** refunds.
	 * **Design:** SRP — shapes one request; the answer is the refund or the purchase ({@link ChipRefundAnswer}).
	 */
	public refundPurchase(id: string, amount: number | null = null): ChipProgram<ChipRefundAnswer> {
		const request = HttpClientRequest.post(`/purchases/${segment(id)}/refund/`);
		return this.json("refundPurchase", amount === null ? request : withJsonBody(request, { amount }), ChipRefundAnswerSchema);
	}

	/**
	 * Marks a purchase paid outside CHIP (cash, bank transfer). `POST /purchases/{id}/mark_as_paid/`.
	 *
	 * **How to use:** `api.markPurchaseAsPaid(id, paidOnUnixSeconds)`.
	 * **Where to use:** invoices settled offline.
	 * **Design:** SRP — shapes one request.
	 */
	public markPurchaseAsPaid(id: string, paidOn: number | null = null): ChipProgram<ChipPurchase> {
		const request = HttpClientRequest.post(`/purchases/${segment(id)}/mark_as_paid/`);
		return this.json("markPurchaseAsPaid", paidOn === null ? request : withJsonBody(request, { paid_on: paidOn }), ChipPurchaseSchema);
	}

	/**
	 * Emails a purchase's invoice to the client again. `POST /purchases/{id}/resend_invoice/`.
	 *
	 * **How to use:** `api.resendInvoice(id)`.
	 * **Where to use:** support actions.
	 * **Design:** SRP — shapes one request.
	 */
	public resendInvoice(id: string): ChipProgram<ChipPurchase> {
		return this.json("resendInvoice", HttpClientRequest.post(`/purchases/${segment(id)}/resend_invoice/`), ChipPurchaseSchema);
	}

	/**
	 * The payment methods a brand may offer for a currency (and amount, country, recurring, …). `GET /payment_methods/`.
	 *
	 * **How to use:** `api.listPaymentMethods({ brand_id, currency: "MYR" })`.
	 * **Where to use:** building a payment-method picker.
	 * **Design:** SRP — shapes one request.
	 */
	public listPaymentMethods(query: ChipPaymentMethodQuery): ChipProgram<ChipPaymentMethods> {
		return this.json("listPaymentMethods", withQuery(HttpClientRequest.get("/payment_methods/"), query), ChipPaymentMethodsSchema);
	}

	/**
	 * Creates a client. `POST /clients/`.
	 *
	 * **How to use:** `api.createClient({ email, full_name })`.
	 * **Where to use:** saving a payer, so purchases can store cards against `client_id`.
	 * **Design:** SRP — shapes one request.
	 */
	public createClient(input: ChipClientInput): ChipProgram<ChipClient> {
		return this.json("createClient", withJsonBody(HttpClientRequest.post("/clients/"), input), ChipClientSchema);
	}

	/**
	 * Lists clients. `GET /clients/`.
	 *
	 * **How to use:** `api.listClients({ q: "email@example.com" })`.
	 * **Where to use:** finding a payer.
	 * **Design:** SRP — shapes one request.
	 */
	public listClients(query: ChipClientQuery = {}): ChipProgram<ChipPage<ChipClient>> {
		return this.json("listClients", withQuery(HttpClientRequest.get("/clients/"), query), chipPageOf(ChipClientSchema));
	}

	/**
	 * Reads one client. `GET /clients/{id}/`.
	 *
	 * **How to use:** `api.getClient(id)`.
	 * **Where to use:** payer detail views.
	 * **Design:** SRP — shapes one request.
	 */
	public getClient(id: string): ChipProgram<ChipClient> {
		return this.json("getClient", HttpClientRequest.get(`/clients/${segment(id)}/`), ChipClientSchema);
	}

	/**
	 * Replaces a client's details. `PUT /clients/{id}/`.
	 *
	 * **How to use:** `api.replaceClient(id, { email, full_name })`.
	 * **Where to use:** profile sync.
	 * **Design:** SRP — shapes one request.
	 */
	public replaceClient(id: string, input: ChipClientInput): ChipProgram<ChipClient> {
		return this.json("replaceClient", withJsonBody(HttpClientRequest.put(`/clients/${segment(id)}/`), input), ChipClientSchema);
	}

	/**
	 * Changes some of a client's details. `PATCH /clients/{id}/`.
	 *
	 * **How to use:** `api.updateClient(id, { phone })`.
	 * **Where to use:** profile edits.
	 * **Design:** SRP — shapes one request.
	 */
	public updateClient(id: string, input: ChipClientInput): ChipProgram<ChipClient> {
		return this.json("updateClient", withJsonBody(PATCH(`/clients/${segment(id)}/`), input), ChipClientSchema);
	}

	/**
	 * Deletes a client. `DELETE /clients/{id}/`.
	 *
	 * **How to use:** `api.deleteClient(id)`.
	 * **Where to use:** erasure requests.
	 * **Design:** SRP — shapes one request; nothing to read back.
	 */
	public deleteClient(id: string): ChipProgram<void> {
		return this.acknowledged("deleteClient", DELETE(`/clients/${segment(id)}/`));
	}

	/**
	 * A client's stored cards. `GET /clients/{id}/recurring_tokens/`.
	 *
	 * **How to use:** `api.listRecurringTokens(clientId)`.
	 * **Where to use:** "saved cards" views.
	 * **Design:** SRP — shapes one request.
	 */
	public listRecurringTokens(clientId: string): ChipProgram<ChipPage<ChipRecurringToken>> {
		return this.json("listRecurringTokens", HttpClientRequest.get(`/clients/${segment(clientId)}/recurring_tokens/`), chipPageOf(ChipRecurringTokenSchema));
	}

	/**
	 * One stored card of a client. `GET /clients/{client}/recurring_tokens/{purchase}/`.
	 *
	 * **How to use:** `api.getRecurringToken(clientId, purchaseId)`.
	 * **Where to use:** card detail views.
	 * **Design:** SRP — shapes one request.
	 */
	public getRecurringToken(clientId: string, purchaseId: string): ChipProgram<ChipRecurringToken> {
		return this.json("getRecurringToken", HttpClientRequest.get(`/clients/${segment(clientId)}/recurring_tokens/${segment(purchaseId)}/`), ChipRecurringTokenSchema);
	}

	/**
	 * Deletes a stored card of a client. `DELETE /clients/{client}/recurring_tokens/{purchase}/`.
	 *
	 * **How to use:** `api.deleteClientRecurringToken(clientId, purchaseId)`.
	 * **Where to use:** a payer removing a saved card.
	 * **Design:** SRP — shapes one request; nothing to read back.
	 */
	public deleteClientRecurringToken(clientId: string, purchaseId: string): ChipProgram<void> {
		return this.acknowledged("deleteClientRecurringToken", DELETE(`/clients/${segment(clientId)}/recurring_tokens/${segment(purchaseId)}/`));
	}

	/**
	 * Registers a webhook. `POST /webhooks/`.
	 *
	 * **How to use:** `api.createWebhook({ title, callback, events: ["purchase.paid"] })`; keep the answer's `public_key`
	 * to verify its deliveries.
	 * **Where to use:** deployment set-up.
	 * **Design:** SRP — shapes one request.
	 */
	public createWebhook(input: ChipWebhookInput): ChipProgram<ChipWebhook> {
		return this.json("createWebhook", withJsonBody(HttpClientRequest.post("/webhooks/"), input), ChipWebhookSchema);
	}

	/**
	 * Lists webhooks. `GET /webhooks/`.
	 *
	 * **How to use:** `api.listWebhooks()`.
	 * **Where to use:** checking a deployment's registration.
	 * **Design:** SRP — shapes one request.
	 */
	public listWebhooks(): ChipProgram<ChipPage<ChipWebhook>> {
		return this.json("listWebhooks", HttpClientRequest.get("/webhooks/"), chipPageOf(ChipWebhookSchema));
	}

	/**
	 * Reads one webhook (its `public_key` included). `GET /webhooks/{id}/`.
	 *
	 * **How to use:** `api.getWebhook(id)`.
	 * **Where to use:** loading the key that verifies a webhook's deliveries.
	 * **Design:** SRP — shapes one request.
	 */
	public getWebhook(id: string): ChipProgram<ChipWebhook> {
		return this.json("getWebhook", HttpClientRequest.get(`/webhooks/${segment(id)}/`), ChipWebhookSchema);
	}

	/**
	 * Replaces a webhook. `PUT /webhooks/{id}/`.
	 *
	 * **How to use:** `api.replaceWebhook(id, { title, callback, all_events: true })`.
	 * **Where to use:** moving a deployment.
	 * **Design:** SRP — shapes one request.
	 */
	public replaceWebhook(id: string, input: ChipWebhookInput): ChipProgram<ChipWebhook> {
		return this.json("replaceWebhook", withJsonBody(HttpClientRequest.put(`/webhooks/${segment(id)}/`), input), ChipWebhookSchema);
	}

	/**
	 * Changes some of a webhook. `PATCH /webhooks/{id}/`.
	 *
	 * **How to use:** `api.updateWebhook(id, { title, callback, events })`.
	 * **Where to use:** changing subscribed events.
	 * **Design:** SRP — shapes one request.
	 */
	public updateWebhook(id: string, input: ChipWebhookInput): ChipProgram<ChipWebhook> {
		return this.json("updateWebhook", withJsonBody(PATCH(`/webhooks/${segment(id)}/`), input), ChipWebhookSchema);
	}

	/**
	 * Removes a webhook. `DELETE /webhooks/{id}/`.
	 *
	 * **How to use:** `api.deleteWebhook(id)`.
	 * **Where to use:** tearing a deployment down.
	 * **Design:** SRP — shapes one request; nothing to read back.
	 */
	public deleteWebhook(id: string): ChipProgram<void> {
		return this.acknowledged("deleteWebhook", DELETE(`/webhooks/${segment(id)}/`));
	}

	/**
	 * The company public key (PEM) that signs success callbacks. `GET /public_key/`.
	 *
	 * **How to use:** `api.getPublicKey()`; configure it as the kit's `publicKeyPem`.
	 * **Where to use:** set-up and key rotation.
	 * **Design:** SRP — shapes one request.
	 */
	public getPublicKey(): ChipProgram<string> {
		return this.json("getPublicKey", HttpClientRequest.get("/public_key/"), PublicKeySchema);
	}

	/**
	 * Balances by currency. `GET /account/json/balance/`.
	 *
	 * **How to use:** `api.getBalance({ currency: "MYR" })`.
	 * **Where to use:** finance dashboards.
	 * **Design:** SRP — shapes one request.
	 */
	public getBalance(query: ChipAccountQuery = {}): ChipProgram<ChipBalances> {
		return this.json("getBalance", withQuery(HttpClientRequest.get("/account/json/balance/"), query), ChipBalancesSchema);
	}

	/**
	 * Turnover in and out over a period. `GET /account/json/turnover/`.
	 *
	 * **How to use:** `api.getTurnover({ from, to })`.
	 * **Where to use:** finance reports.
	 * **Design:** SRP — shapes one request.
	 */
	public getTurnover(query: ChipAccountQuery = {}): ChipProgram<ChipTurnover> {
		return this.json("getTurnover", withQuery(HttpClientRequest.get("/account/json/turnover/"), query), ChipTurnoverSchema);
	}

	/**
	 * Starts building a company statement export. `POST /company_statements/`.
	 *
	 * **How to use:** `api.createCompanyStatement({ from, to })`; poll `getCompanyStatement` for `download_url`.
	 * **Where to use:** accounting exports.
	 * **Design:** SRP — shapes one request.
	 */
	public createCompanyStatement(query: ChipStatementQuery = {}): ChipProgram<ChipCompanyStatement> {
		return this.json("createCompanyStatement", withQuery(HttpClientRequest.post("/company_statements/"), query), ChipCompanyStatementSchema);
	}

	/**
	 * Reads one company statement. `GET /company_statements/{id}/`.
	 *
	 * **How to use:** `api.getCompanyStatement(id)`.
	 * **Where to use:** polling an export.
	 * **Design:** SRP — shapes one request.
	 */
	public getCompanyStatement(id: string): ChipProgram<ChipCompanyStatement> {
		return this.json("getCompanyStatement", HttpClientRequest.get(`/company_statements/${segment(id)}/`), ChipCompanyStatementSchema);
	}

	/**
	 * Cancels a company statement still being built. `POST /company_statements/{id}/cancel/`.
	 *
	 * **How to use:** `api.cancelCompanyStatement(id)`.
	 * **Where to use:** abandoning an export.
	 * **Design:** SRP — shapes one request.
	 */
	public cancelCompanyStatement(id: string): ChipProgram<ChipCompanyStatement> {
		return this.json("cancelCompanyStatement", HttpClientRequest.post(`/company_statements/${segment(id)}/cancel/`), ChipCompanyStatementSchema);
	}
}
