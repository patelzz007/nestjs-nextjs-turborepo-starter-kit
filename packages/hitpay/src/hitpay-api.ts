import { VendorApi, withJsonBody, withQuery, type VendorCallError, type VendorCallOptions } from "@kit/effect";
import type { Effect } from "effect";
import { HttpClientRequest, type HttpClient } from "effect/http";

import {
	HitpayBalanceSchema,
	HitpayBalanceTransactionSchema,
	HitpayChargeSchema,
	hitpayListOf,
	HitpayPaymentAttemptSchema,
	HitpayPaymentRequestSchema,
	HitpayPayoutSchema,
	HitpayRecurringBillingSchema,
	HitpayRefundSchema,
	HitpaySavedCardChargeSchema,
	HitpaySubscriptionPlanSchema,
	HitpayWebhookEndpointSchema,
	type HitpayBalance,
	type HitpayBalanceTransaction,
	type HitpayCharge,
	type HitpayChargeQuery,
	type HitpayList,
	type HitpayPaymentAttempt,
	type HitpayPaymentAttemptQuery,
	type HitpayPaymentRequest,
	type HitpayPaymentRequestInput,
	type HitpayPaymentRequestQuery,
	type HitpayPayout,
	type HitpayRecurringBilling,
	type HitpayRecurringBillingInput,
	type HitpayRecurringBillingQuery,
	type HitpayRecurringBillingUpdate,
	type HitpayRefund,
	type HitpayRefundInput,
	type HitpaySavedCardCharge,
	type HitpaySavedCardChargeInput,
	type HitpaySubscriptionPlan,
	type HitpaySubscriptionPlanInput,
	type HitpayWebhookEndpoint,
	type HitpayWebhookEndpointInput,
	type HitpayWindowQuery,
} from "./hitpay-schemas";

/** A HitPay program: it needs the HTTP client the kit's layer provides, and fails with a vendor error. */
export type HitpayProgram<TValue> = Effect.Effect<TValue, VendorCallError, HttpClient.HttpClient>;

/** The vendor name HitPay calls are logged and reported under. */
const VENDOR = "hitpay";
const DELETE = HttpClientRequest.make("DELETE");

/**
 * A path segment for an id: encoded, so an id can never change the path it is sent to.
 *
 * **Design:** SRP — one encoding rule for every operation (DRY).
 */
function segment(id: string): string {
	return encodeURIComponent(id);
}

/**
 * Every HitPay operation the kit offers, as Effect programs (decision E1): payment requests, charges and payment
 * attempts, refunds, balances and their transactions, payouts, subscription plans, recurring billing and saved-card
 * charges, and webhook endpoints. Each program runs under the kit's call policy; base URL and authentication come
 * from the layer, so the class never sees the key.
 *
 * **How to use:** in Effect code, `yield* client.api.createPaymentRequest({ amount: "10.00", currency: "MYR" })` with the
 * kit's layer provided; in Promise code, `client.run((api) => api.createPaymentRequest(…))` ({@link HitpayClient}).
 * **Where to use:** anything that talks to HitPay; the {@link HitpayPaymentGateway} adapter is built on it.
 * **Design:** SRP — one method per documented operation, each only shaping its request; Inheritance — sending,
 * policy and parsing come from `VendorApi` (DRY); DIP — needs `HttpClient` from context, never a concrete client.
 */
export class HitpayApi extends VendorApi {
	/**
	 * Keeps the call policy.
	 *
	 * **How to use:** `new HitpayApi(options)` with parsed {@link HitpayOptions} (or any call options).
	 * **Where to use:** {@link HitpayClient} builds it; Effect code may build its own.
	 * **Design:** DIP — the policy is injected.
	 */
	public constructor(policy: VendorCallOptions) {
		super(VENDOR, policy);
	}

	/**
	 * Opens a payment request (hosted checkout). `POST /payment-requests`.
	 *
	 * **How to use:** `api.createPaymentRequest({ amount: minorToDecimal(1000), currency: "MYR", reference_number: id })`.
	 * **Where to use:** starting a checkout.
	 * **Design:** SRP — shapes one request.
	 */
	public createPaymentRequest(input: HitpayPaymentRequestInput): HitpayProgram<HitpayPaymentRequest> {
		return this.json("createPaymentRequest", withJsonBody(HttpClientRequest.post("/payment-requests"), input), HitpayPaymentRequestSchema);
	}

	/**
	 * Lists payment requests. `GET /payment-requests`.
	 *
	 * **How to use:** `api.listPaymentRequests({ per_page: 50, current_page: 2 })`.
	 * **Where to use:** reconciliation and back-office views.
	 * **Design:** SRP — shapes one request; the list shape is normalised by `hitpayListOf`.
	 */
	public listPaymentRequests(query: HitpayPaymentRequestQuery = {}): HitpayProgram<HitpayList<HitpayPaymentRequest>> {
		return this.json("listPaymentRequests", withQuery(HttpClientRequest.get("/payment-requests"), query), hitpayListOf(HitpayPaymentRequestSchema));
	}

	/**
	 * Reads one payment request, its charges included. `GET /payment-requests/{id}`.
	 *
	 * **How to use:** `api.getPaymentRequest(id)`.
	 * **Where to use:** status checks and reconciliation.
	 * **Design:** SRP — shapes one request.
	 */
	public getPaymentRequest(id: string): HitpayProgram<HitpayPaymentRequest> {
		return this.json("getPaymentRequest", HttpClientRequest.get(`/payment-requests/${segment(id)}`), HitpayPaymentRequestSchema);
	}

	/**
	 * Changes a payment request before it is paid. `PUT /payment-requests/{id}`.
	 *
	 * **How to use:** `api.updatePaymentRequest(id, { amount: "12.00", currency: "MYR" })`.
	 * **Where to use:** correcting an open checkout.
	 * **Design:** SRP — shapes one request.
	 */
	public updatePaymentRequest(id: string, input: HitpayPaymentRequestInput): HitpayProgram<HitpayPaymentRequest> {
		return this.json("updatePaymentRequest", withJsonBody(HttpClientRequest.put(`/payment-requests/${segment(id)}`), input), HitpayPaymentRequestSchema);
	}

	/**
	 * Deletes a payment request that was not paid. `DELETE /payment-requests/{id}`.
	 *
	 * **How to use:** `api.deletePaymentRequest(id)`.
	 * **Where to use:** cancelling an abandoned checkout.
	 * **Design:** SRP — shapes one request; nothing to read back.
	 */
	public deletePaymentRequest(id: string): HitpayProgram<void> {
		return this.acknowledged("deletePaymentRequest", DELETE(`/payment-requests/${segment(id)}`));
	}

	/**
	 * Lists charges. `GET /charges`.
	 *
	 * **How to use:** `api.listCharges({ status: "succeeded", per_page: 100, cursor })`.
	 * **Where to use:** reconciliation, reporting.
	 * **Design:** SRP — shapes one request.
	 */
	public listCharges(query: HitpayChargeQuery = {}): HitpayProgram<HitpayList<HitpayCharge>> {
		return this.json("listCharges", withQuery(HttpClientRequest.get("/charges"), query), hitpayListOf(HitpayChargeSchema));
	}

	/**
	 * Reads one charge. `GET /charges/{id}`.
	 *
	 * **How to use:** `api.getCharge(chargeId)`.
	 * **Where to use:** following a charge event, refunds.
	 * **Design:** SRP — shapes one request.
	 */
	public getCharge(id: string): HitpayProgram<HitpayCharge> {
		return this.json("getCharge", HttpClientRequest.get(`/charges/${segment(id)}`), HitpayChargeSchema);
	}

	/**
	 * Lists every attempt to pay a charge, declined cards included. `GET /charges/{id}/payment-attempts`.
	 *
	 * **How to use:** `api.listPaymentAttempts(chargeId, { status: "failed" })`.
	 * **Where to use:** support views explaining a failed payment.
	 * **Design:** SRP — shapes one request.
	 */
	public listPaymentAttempts(chargeId: string, query: HitpayPaymentAttemptQuery = {}): HitpayProgram<HitpayList<HitpayPaymentAttempt>> {
		return this.json(
			"listPaymentAttempts",
			withQuery(HttpClientRequest.get(`/charges/${segment(chargeId)}/payment-attempts`), query),
			hitpayListOf(HitpayPaymentAttemptSchema),
		);
	}

	/**
	 * Refunds (part of) a charge. `POST /refund`.
	 *
	 * **How to use:** `api.createRefund({ payment_id: chargeId, amount: minorToDecimal(500) })`.
	 * **Where to use:** refunds; note HitPay refunds charges, not payment requests.
	 * **Design:** SRP — shapes one request.
	 */
	public createRefund(input: HitpayRefundInput): HitpayProgram<HitpayRefund> {
		return this.json("createRefund", withJsonBody(HttpClientRequest.post("/refund"), input), HitpayRefundSchema);
	}

	/**
	 * Reads one refund. `GET /refund/{id}`.
	 *
	 * **How to use:** `api.getRefund(refundId)`.
	 * **Where to use:** following a pending refund.
	 * **Design:** SRP — shapes one request.
	 */
	public getRefund(id: string): HitpayProgram<HitpayRefund> {
		return this.json("getRefund", HttpClientRequest.get(`/refund/${segment(id)}`), HitpayRefundSchema);
	}

	/**
	 * The account's balances per currency. `GET /balances`.
	 *
	 * **How to use:** `api.listBalances()`.
	 * **Where to use:** finance dashboards.
	 * **Design:** SRP — shapes one request.
	 */
	public listBalances(): HitpayProgram<HitpayList<HitpayBalance>> {
		return this.json("listBalances", HttpClientRequest.get("/balances"), hitpayListOf(HitpayBalanceSchema));
	}

	/**
	 * The movements of one balance provider's balance. `GET /balances/{provider}/transactions`.
	 *
	 * **How to use:** `api.listBalanceTransactions("hitpay", { created_at_from: "2026-01-01" })`.
	 * **Where to use:** finance reconciliation.
	 * **Design:** SRP — shapes one request.
	 */
	public listBalanceTransactions(balanceProvider: string, query: HitpayWindowQuery = {}): HitpayProgram<HitpayList<HitpayBalanceTransaction>> {
		return this.json(
			"listBalanceTransactions",
			withQuery(HttpClientRequest.get(`/balances/${segment(balanceProvider)}/transactions`), query),
			hitpayListOf(HitpayBalanceTransactionSchema),
		);
	}

	/**
	 * Lists payouts to the linked bank account. `GET /payouts`.
	 *
	 * **How to use:** `api.listPayouts({ status: "paid" })`.
	 * **Where to use:** settlement reconciliation.
	 * **Design:** SRP — shapes one request.
	 */
	public listPayouts(query: HitpayWindowQuery = {}): HitpayProgram<HitpayList<HitpayPayout>> {
		return this.json("listPayouts", withQuery(HttpClientRequest.get("/payouts"), query), hitpayListOf(HitpayPayoutSchema));
	}

	/**
	 * Reads one payout. `GET /payouts/{id}`.
	 *
	 * **How to use:** `api.getPayout(payoutId)`.
	 * **Where to use:** settlement detail views.
	 * **Design:** SRP — shapes one request.
	 */
	public getPayout(id: string): HitpayProgram<HitpayPayout> {
		return this.json("getPayout", HttpClientRequest.get(`/payouts/${segment(id)}`), HitpayPayoutSchema);
	}

	/**
	 * Creates a subscription plan. `POST /subscription-plan`.
	 *
	 * **How to use:** `api.createSubscriptionPlan({ name: "Pro", cycle: "monthly", amount: "29.00", currency: "MYR" })`.
	 * **Where to use:** product catalogue set-up.
	 * **Design:** SRP — shapes one request.
	 */
	public createSubscriptionPlan(input: HitpaySubscriptionPlanInput): HitpayProgram<HitpaySubscriptionPlan> {
		return this.json("createSubscriptionPlan", withJsonBody(HttpClientRequest.post("/subscription-plan"), input), HitpaySubscriptionPlanSchema);
	}

	/**
	 * Lists subscription plans. `GET /subscription-plan`.
	 *
	 * **How to use:** `api.listSubscriptionPlans()`.
	 * **Where to use:** catalogue views.
	 * **Design:** SRP — shapes one request.
	 */
	public listSubscriptionPlans(): HitpayProgram<HitpayList<HitpaySubscriptionPlan>> {
		return this.json("listSubscriptionPlans", HttpClientRequest.get("/subscription-plan"), hitpayListOf(HitpaySubscriptionPlanSchema));
	}

	/**
	 * Reads one subscription plan. `GET /subscription-plan/{id}`.
	 *
	 * **How to use:** `api.getSubscriptionPlan(planId)`.
	 * **Where to use:** catalogue detail views.
	 * **Design:** SRP — shapes one request.
	 */
	public getSubscriptionPlan(id: string): HitpayProgram<HitpaySubscriptionPlan> {
		return this.json("getSubscriptionPlan", HttpClientRequest.get(`/subscription-plan/${segment(id)}`), HitpaySubscriptionPlanSchema);
	}

	/**
	 * Changes a subscription plan. `PUT /subscription-plan/{id}`.
	 *
	 * **How to use:** `api.updateSubscriptionPlan(planId, { name: "Pro", cycle: "monthly", amount: "39.00" })`.
	 * **Where to use:** catalogue edits.
	 * **Design:** SRP — shapes one request.
	 */
	public updateSubscriptionPlan(id: string, input: HitpaySubscriptionPlanInput): HitpayProgram<HitpaySubscriptionPlan> {
		return this.json("updateSubscriptionPlan", withJsonBody(HttpClientRequest.put(`/subscription-plan/${segment(id)}`), input), HitpaySubscriptionPlanSchema);
	}

	/**
	 * Deletes a subscription plan. `DELETE /subscription-plan/{id}`.
	 *
	 * **How to use:** `api.deleteSubscriptionPlan(planId)`.
	 * **Where to use:** retiring a plan.
	 * **Design:** SRP — shapes one request; nothing to read back.
	 */
	public deleteSubscriptionPlan(id: string): HitpayProgram<void> {
		return this.acknowledged("deleteSubscriptionPlan", DELETE(`/subscription-plan/${segment(id)}`));
	}

	/**
	 * Creates a recurring billing: a subscription from a plan, or (no plan, `save_card: true`) a card to charge later.
	 * `POST /recurring-billing`.
	 *
	 * **How to use:** `api.createRecurringBilling({ plan_id, customer_email, start_date: "2026-12-10" })`; send the payer to
	 * the answer's `url`.
	 * **Where to use:** subscription sign-up, saving a card.
	 * **Design:** SRP — shapes one request.
	 */
	public createRecurringBilling(input: HitpayRecurringBillingInput): HitpayProgram<HitpayRecurringBilling> {
		return this.json("createRecurringBilling", withJsonBody(HttpClientRequest.post("/recurring-billing"), input), HitpayRecurringBillingSchema);
	}

	/**
	 * Lists recurring billings. `GET /recurring-billing`.
	 *
	 * **How to use:** `api.listRecurringBillings({ customer_email })`.
	 * **Where to use:** a customer's subscriptions view.
	 * **Design:** SRP — shapes one request.
	 */
	public listRecurringBillings(query: HitpayRecurringBillingQuery = {}): HitpayProgram<HitpayList<HitpayRecurringBilling>> {
		return this.json("listRecurringBillings", withQuery(HttpClientRequest.get("/recurring-billing"), query), hitpayListOf(HitpayRecurringBillingSchema));
	}

	/**
	 * Reads one recurring billing, with the saved card's brand and last four digits. `GET /recurring-billing/{id}`.
	 *
	 * **How to use:** `api.getRecurringBilling(id)`.
	 * **Where to use:** subscription detail, "card ending 4242".
	 * **Design:** SRP — shapes one request.
	 */
	public getRecurringBilling(id: string): HitpayProgram<HitpayRecurringBilling> {
		return this.json("getRecurringBilling", HttpClientRequest.get(`/recurring-billing/${segment(id)}`), HitpayRecurringBillingSchema);
	}

	/**
	 * Changes a recurring billing's amount or cycle, effective from the next cycle. `PUT /recurring-billing/{id}`.
	 *
	 * **How to use:** `api.updateRecurringBilling(id, { amount: "39.00" })`.
	 * **Where to use:** plan changes.
	 * **Design:** SRP — shapes one request.
	 */
	public updateRecurringBilling(id: string, input: HitpayRecurringBillingUpdate): HitpayProgram<HitpayRecurringBilling> {
		return this.json("updateRecurringBilling", withJsonBody(HttpClientRequest.put(`/recurring-billing/${segment(id)}`), input), HitpayRecurringBillingSchema);
	}

	/**
	 * Cancels a recurring billing. `DELETE /recurring-billing/{id}`.
	 *
	 * **How to use:** `api.deleteRecurringBilling(id)`.
	 * **Where to use:** subscription cancellation.
	 * **Design:** SRP — shapes one request; nothing to read back.
	 */
	public deleteRecurringBilling(id: string): HitpayProgram<void> {
		return this.acknowledged("deleteRecurringBilling", DELETE(`/recurring-billing/${segment(id)}`));
	}

	/**
	 * Charges the card saved on a recurring billing. `POST /charge/recurring-billing/{id}`.
	 *
	 * **How to use:** `api.chargeSavedCard(recurringBillingId, { amount: "15.00", currency: "MYR" })`.
	 * **Where to use:** usage-based or one-click charges.
	 * **Design:** SRP — shapes one request.
	 */
	public chargeSavedCard(recurringBillingId: string, input: HitpaySavedCardChargeInput): HitpayProgram<HitpaySavedCardCharge> {
		return this.json("chargeSavedCard", withJsonBody(HttpClientRequest.post(`/charge/recurring-billing/${segment(recurringBillingId)}`), input), HitpaySavedCardChargeSchema);
	}

	/**
	 * Registers a webhook endpoint for the given events. `POST /webhook-events`.
	 *
	 * **How to use:** `api.createWebhookEndpoint({ name: "payments", url, event_types: ["payment_request.completed"] })`.
	 * **Where to use:** deployment set-up (instead of clicking through the dashboard).
	 * **Design:** SRP — shapes one request.
	 */
	public createWebhookEndpoint(input: HitpayWebhookEndpointInput): HitpayProgram<HitpayWebhookEndpoint> {
		return this.json("createWebhookEndpoint", withJsonBody(HttpClientRequest.post("/webhook-events"), input), HitpayWebhookEndpointSchema);
	}

	/**
	 * Lists the registered webhook endpoints. `GET /webhook-events`.
	 *
	 * **How to use:** `api.listWebhookEndpoints()`.
	 * **Where to use:** checking a deployment's registration.
	 * **Design:** SRP — shapes one request.
	 */
	public listWebhookEndpoints(): HitpayProgram<HitpayList<HitpayWebhookEndpoint>> {
		return this.json("listWebhookEndpoints", HttpClientRequest.get("/webhook-events"), hitpayListOf(HitpayWebhookEndpointSchema));
	}

	/**
	 * Reads one webhook endpoint. `GET /webhook-events/{id}`.
	 *
	 * **How to use:** `api.getWebhookEndpoint(id)`.
	 * **Where to use:** checking a registration.
	 * **Design:** SRP — shapes one request.
	 */
	public getWebhookEndpoint(id: string): HitpayProgram<HitpayWebhookEndpoint> {
		return this.json("getWebhookEndpoint", HttpClientRequest.get(`/webhook-events/${segment(id)}`), HitpayWebhookEndpointSchema);
	}

	/**
	 * Changes a webhook endpoint's URL or events. `PUT /webhook-events/{id}`.
	 *
	 * **How to use:** `api.updateWebhookEndpoint(id, { name, url, event_types })`.
	 * **Where to use:** moving a deployment's callback URL.
	 * **Design:** SRP — shapes one request.
	 */
	public updateWebhookEndpoint(id: string, input: HitpayWebhookEndpointInput): HitpayProgram<HitpayWebhookEndpoint> {
		return this.json("updateWebhookEndpoint", withJsonBody(HttpClientRequest.put(`/webhook-events/${segment(id)}`), input), HitpayWebhookEndpointSchema);
	}

	/**
	 * Removes a webhook endpoint. `DELETE /webhook-events/{id}`.
	 *
	 * **How to use:** `api.deleteWebhookEndpoint(id)`.
	 * **Where to use:** tearing a deployment down.
	 * **Design:** SRP — shapes one request; nothing to read back.
	 */
	public deleteWebhookEndpoint(id: string): HitpayProgram<void> {
		return this.acknowledged("deleteWebhookEndpoint", DELETE(`/webhook-events/${segment(id)}`));
	}
}
