import { VendorApi, withJsonBody, withQuery, type VendorCallError, type VendorCallOptions } from "@kit/effect";
import type { Effect } from "effect";
import { HttpClientRequest, type HttpClient } from "effect/http";

import {
	BillplzBankAccountListSchema,
	BillplzBankAccountSchema,
	BillplzBillSchema,
	BillplzCardChargeSchema,
	BillplzCardSchema,
	BillplzCollectionPageSchema,
	BillplzCollectionSchema,
	BillplzFpxBankListSchema,
	BillplzOpenCollectionPageSchema,
	BillplzOpenCollectionSchema,
	BillplzPaymentGatewayListSchema,
	BillplzPaymentMethodListSchema,
	BillplzPayoutCollectionSchema,
	BillplzPayoutSchema,
	BillplzReceiptDeliverySchema,
	BillplzRegistrationSchema,
	BillplzTransactionPageSchema,
	BillplzWebhookRankSchema,
	type BillplzBankAccount,
	type BillplzBankAccountInput,
	type BillplzBankAccountList,
	type BillplzBill,
	type BillplzBillInput,
	type BillplzCard,
	type BillplzCardCharge,
	type BillplzCardChargeInput,
	type BillplzCardInput,
	type BillplzCollection,
	type BillplzCollectionInput,
	type BillplzCollectionPage,
	type BillplzFpxBankList,
	type BillplzOcbcCardInput,
	type BillplzOpenCollection,
	type BillplzOpenCollectionInput,
	type BillplzOpenCollectionPage,
	type BillplzPageQuery,
	type BillplzPaymentGatewayList,
	type BillplzPaymentMethodList,
	type BillplzPayout,
	type BillplzPayoutCollection,
	type BillplzPayoutInput,
	type BillplzPreauthCaptureInput,
	type BillplzReceiptDelivery,
	type BillplzRegistration,
	type BillplzTransactionPage,
	type BillplzTransactionQuery,
	type BillplzWebhookRank,
} from "./billplz-schemas";

/** A Billplz program: it needs the HTTP client the kit's layer provides, and fails with a vendor error. */
export type BillplzProgram<TValue> = Effect.Effect<TValue, VendorCallError, HttpClient.HttpClient>;

/** How a collection's customer receipts are set: always sent, never sent, or as the account's global setting. */
export type BillplzReceiptSetting = "activate" | "deactivate" | "global";

/** The vendor name Billplz calls are logged and reported under. */
const VENDOR = "billplz";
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
 * Every Billplz operation the kit offers, as Effect programs (decision E1): collections and open collections (v4, with
 * split rules) and their activation and receipt settings, bills and their transactions, payment methods, FPX banks and
 * payment gateway codes, registration checks and the webhook rank, bank account direct verification, payouts (v4
 * payout collections and payouts), and card tokenisation (Senangpay and OCBC: create, delete, charge, pre-authorise,
 * capture). Each program runs under the kit's call policy; base URL and authentication come from the layer.
 *
 * **How to use:** `client.run((api) => api.createBill({ … }))` ({@link BillplzClient}), or `yield* api.getBill(id)` in
 * Effect code with the kit's layer provided.
 * **Where to use:** anything that talks to Billplz; {@link BillplzPaymentGateway} is built on it.
 * **Design:** SRP — one method per documented operation, each only shaping its request; Inheritance — sending, policy
 * and parsing come from `VendorApi` (DRY); DIP — needs `HttpClient` from context, never a concrete client.
 */
export class BillplzApi extends VendorApi {
	/**
	 * Keeps the call policy.
	 *
	 * **How to use:** `new BillplzApi(options)` with parsed {@link BillplzOptions} (or any call options).
	 * **Where to use:** {@link BillplzClient} builds it; Effect code may build its own.
	 * **Design:** DIP — the policy is injected.
	 */
	public constructor(policy: VendorCallOptions) {
		super(VENDOR, policy);
	}

	/**
	 * Creates a collection, with up to two split recipients. `POST /v4/collections`.
	 *
	 * **How to use:** `api.createCollection({ title: "Tuition, June" })`.
	 * **Where to use:** set-up; bills are created inside a collection.
	 * **Design:** SRP — shapes one request.
	 */
	public createCollection(input: BillplzCollectionInput): BillplzProgram<BillplzCollection> {
		return this.json("createCollection", withJsonBody(HttpClientRequest.post("/v4/collections"), input), BillplzCollectionSchema);
	}

	/**
	 * Reads one collection. `GET /v4/collections/{id}`.
	 *
	 * **How to use:** `api.getCollection(collectionId)`.
	 * **Where to use:** set-up checks.
	 * **Design:** SRP — shapes one request.
	 */
	public getCollection(id: string): BillplzProgram<BillplzCollection> {
		return this.json("getCollection", HttpClientRequest.get(`/v4/collections/${segment(id)}`), BillplzCollectionSchema);
	}

	/**
	 * Lists collections, 15 a page. `GET /v4/collections`.
	 *
	 * **How to use:** `api.listCollections({ page: 2, status: "active" })`.
	 * **Where to use:** back-office views.
	 * **Design:** SRP — shapes one request.
	 */
	public listCollections(query: BillplzPageQuery = {}): BillplzProgram<BillplzCollectionPage> {
		return this.json("listCollections", withQuery(HttpClientRequest.get("/v4/collections"), query), BillplzCollectionPageSchema);
	}

	/**
	 * Creates an open collection (a public payment form). `POST /v4/open_collections`.
	 *
	 * **How to use:** `api.createOpenCollection({ title: "Donations", description: "…", fixed_amount: false })`.
	 * **Where to use:** donation and payment-link pages.
	 * **Design:** SRP — shapes one request.
	 */
	public createOpenCollection(input: BillplzOpenCollectionInput): BillplzProgram<BillplzOpenCollection> {
		return this.json("createOpenCollection", withJsonBody(HttpClientRequest.post("/v4/open_collections"), input), BillplzOpenCollectionSchema);
	}

	/**
	 * Reads one open collection. `GET /v4/open_collections/{id}`.
	 *
	 * **How to use:** `api.getOpenCollection(id)`.
	 * **Where to use:** payment-form detail views.
	 * **Design:** SRP — shapes one request.
	 */
	public getOpenCollection(id: string): BillplzProgram<BillplzOpenCollection> {
		return this.json("getOpenCollection", HttpClientRequest.get(`/v4/open_collections/${segment(id)}`), BillplzOpenCollectionSchema);
	}

	/**
	 * Lists open collections, 15 a page. `GET /v4/open_collections`.
	 *
	 * **How to use:** `api.listOpenCollections({ page: 1 })`.
	 * **Where to use:** back-office views.
	 * **Design:** SRP — shapes one request.
	 */
	public listOpenCollections(query: BillplzPageQuery = {}): BillplzProgram<BillplzOpenCollectionPage> {
		return this.json("listOpenCollections", withQuery(HttpClientRequest.get("/v4/open_collections"), query), BillplzOpenCollectionPageSchema);
	}

	/**
	 * Activates a collection or open collection. `POST /v3/collections/{id}/activate`.
	 *
	 * **How to use:** `api.activateCollection(id)`.
	 * **Where to use:** reopening a collection.
	 * **Design:** SRP — shapes one request; nothing to read back.
	 */
	public activateCollection(id: string): BillplzProgram<void> {
		return this.acknowledged("activateCollection", HttpClientRequest.post(`/v3/collections/${segment(id)}/activate`));
	}

	/**
	 * Deactivates a collection or open collection. `POST /v3/collections/{id}/deactivate`.
	 *
	 * **How to use:** `api.deactivateCollection(id)`.
	 * **Where to use:** closing a collection.
	 * **Design:** SRP — shapes one request; nothing to read back.
	 */
	public deactivateCollection(id: string): BillplzProgram<void> {
		return this.acknowledged("deactivateCollection", HttpClientRequest.post(`/v3/collections/${segment(id)}/deactivate`));
	}

	/**
	 * Reads a collection's customer receipt setting. `GET /v4/collections/{id}/customer_receipt_delivery`.
	 *
	 * **How to use:** `api.getReceiptDelivery(collectionId)`.
	 * **Where to use:** notification settings views.
	 * **Design:** SRP — shapes one request.
	 */
	public getReceiptDelivery(collectionId: string): BillplzProgram<BillplzReceiptDelivery> {
		return this.json("getReceiptDelivery", HttpClientRequest.get(`/v4/collections/${segment(collectionId)}/customer_receipt_delivery`), BillplzReceiptDeliverySchema);
	}

	/**
	 * Sets a collection's customer receipts: always, never, or as the account's global setting.
	 * `POST /v4/collections/{id}/customer_receipt_delivery/{activate|deactivate|global}`.
	 *
	 * **How to use:** `api.setReceiptDelivery(collectionId, "global")`.
	 * **Where to use:** notification settings.
	 * **Design:** SRP — shapes one request; OCP — the setting is a value, not three methods.
	 */
	public setReceiptDelivery(collectionId: string, setting: BillplzReceiptSetting): BillplzProgram<void> {
		return this.acknowledged("setReceiptDelivery", HttpClientRequest.post(`/v4/collections/${segment(collectionId)}/customer_receipt_delivery/${setting}`));
	}

	/**
	 * Creates a bill (a checkout page). `POST /v3/bills`.
	 *
	 * **How to use:** `api.createBill({ collection_id, email, name, amount: 1500, callback_url, description })`.
	 * **Where to use:** starting a checkout; add `?auto_submit=true` to its URL to skip Billplz's page (bank code in
	 * `reference_1`, label `Bank Code`).
	 * **Design:** SRP — shapes one request.
	 */
	public createBill(input: BillplzBillInput): BillplzProgram<BillplzBill> {
		return this.json("createBill", withJsonBody(HttpClientRequest.post("/v3/bills"), input), BillplzBillSchema);
	}

	/**
	 * Reads one bill (rate-limited by Billplz: prefer the signed callback and redirect). `GET /v3/bills/{id}`.
	 *
	 * **How to use:** `api.getBill(billId)`.
	 * **Where to use:** reconciliation.
	 * **Design:** SRP — shapes one request.
	 */
	public getBill(id: string): BillplzProgram<BillplzBill> {
		return this.json("getBill", HttpClientRequest.get(`/v3/bills/${segment(id)}`), BillplzBillSchema);
	}

	/**
	 * Deletes a bill that is still due (a paid bill answers 422). `DELETE /v3/bills/{id}`.
	 *
	 * **How to use:** `api.deleteBill(billId)`.
	 * **Where to use:** expiring an unpaid checkout.
	 * **Design:** SRP — shapes one request; nothing to read back.
	 */
	public deleteBill(id: string): BillplzProgram<void> {
		return this.acknowledged("deleteBill", DELETE(`/v3/bills/${segment(id)}`));
	}

	/**
	 * Lists a bill's payment attempts, 15 a page. `GET /v3/bills/{id}/transactions`.
	 *
	 * **How to use:** `api.listBillTransactions(billId, { status: "failed" })`.
	 * **Where to use:** support views explaining a failed payment.
	 * **Design:** SRP — shapes one request.
	 */
	public listBillTransactions(billId: string, query: BillplzTransactionQuery = {}): BillplzProgram<BillplzTransactionPage> {
		return this.json("listBillTransactions", withQuery(HttpClientRequest.get(`/v3/bills/${segment(billId)}/transactions`), query), BillplzTransactionPageSchema);
	}

	/**
	 * Lists the payment methods a collection may enable. `GET /v3/collections/{id}/payment_methods`.
	 *
	 * **How to use:** `api.listPaymentMethods(collectionId)`.
	 * **Where to use:** payment settings views.
	 * **Design:** SRP — shapes one request.
	 */
	public listPaymentMethods(collectionId: string): BillplzProgram<BillplzPaymentMethodList> {
		return this.json("listPaymentMethods", HttpClientRequest.get(`/v3/collections/${segment(collectionId)}/payment_methods`), BillplzPaymentMethodListSchema);
	}

	/**
	 * Enables exactly the given payment methods on a collection (every other one is disabled).
	 * `PUT /v3/collections/{id}/payment_methods`.
	 *
	 * **How to use:** `api.updatePaymentMethods(collectionId, ["fpx", "boost"])`.
	 * **Where to use:** payment settings.
	 * **Design:** SRP — shapes one request; the codes become Billplz's `[{ code }]` list here.
	 */
	public updatePaymentMethods(collectionId: string, codes: readonly string[]): BillplzProgram<BillplzPaymentMethodList> {
		const body = { payment_methods: codes.map((code: string): { readonly code: string } => ({ code })) };
		return this.json(
			"updatePaymentMethods",
			withJsonBody(HttpClientRequest.put(`/v3/collections/${segment(collectionId)}/payment_methods`), body),
			BillplzPaymentMethodListSchema,
		);
	}

	/**
	 * The FPX online-banking banks and whether each is up (poll hourly). `GET /v3/fpx_banks`.
	 *
	 * **How to use:** `api.listFpxBanks()`.
	 * **Where to use:** a bank picker for direct-to-bank checkouts.
	 * **Design:** SRP — shapes one request.
	 */
	public listFpxBanks(): BillplzProgram<BillplzFpxBankList> {
		return this.json("listFpxBanks", HttpClientRequest.get("/v3/fpx_banks"), BillplzFpxBankListSchema);
	}

	/**
	 * Every payment gateway code (banks, cards, wallets) and whether each is up (poll hourly). `GET /v4/payment_gateways`.
	 *
	 * **How to use:** `api.listPaymentGateways()`.
	 * **Where to use:** a payment-option picker for direct-to-gateway checkouts.
	 * **Design:** SRP — shapes one request.
	 */
	public listPaymentGateways(): BillplzProgram<BillplzPaymentGatewayList> {
		return this.json("listPaymentGateways", HttpClientRequest.get("/v4/payment_gateways"), BillplzPaymentGatewayListSchema);
	}

	/**
	 * A company-registered bank account number's status. `GET /v3/check/bank_account_number/{number}`.
	 *
	 * **How to use:** `api.checkRegistration("1234567890")`.
	 * **Where to use:** onboarding checks.
	 * **Design:** SRP — shapes one request.
	 */
	public checkRegistration(accountNumber: string): BillplzProgram<BillplzRegistration> {
		return this.json("checkRegistration", HttpClientRequest.get(`/v3/check/bank_account_number/${segment(accountNumber)}`), BillplzRegistrationSchema);
	}

	/**
	 * The account's callback priority (0.0 best, 10.0 worst; reset daily). `GET /v4/webhook_rank`.
	 *
	 * **How to use:** `api.getWebhookRank()`.
	 * **Where to use:** health checks: a falling rank means callbacks are failing.
	 * **Design:** SRP — shapes one request.
	 */
	public getWebhookRank(): BillplzProgram<BillplzWebhookRank> {
		return this.json("getWebhookRank", HttpClientRequest.get("/v4/webhook_rank"), BillplzWebhookRankSchema);
	}

	/**
	 * Up to ten bank accounts under direct verification. `GET /v3/bank_verification_services?account_numbers[]=…`.
	 *
	 * **How to use:** `api.listBankAccounts(["1234", "5678"])`.
	 * **Where to use:** payout recipient checks.
	 * **Design:** SRP — shapes one request.
	 */
	public listBankAccounts(accountNumbers: readonly string[]): BillplzProgram<BillplzBankAccountList> {
		return this.json(
			"listBankAccounts",
			withQuery(HttpClientRequest.get("/v3/bank_verification_services"), { "account_numbers[]": accountNumbers }),
			BillplzBankAccountListSchema,
		);
	}

	/**
	 * One bank account under direct verification. `GET /v3/bank_verification_services/{number}`.
	 *
	 * **How to use:** `api.getBankAccount("1234567890")`.
	 * **Where to use:** payout recipient checks.
	 * **Design:** SRP — shapes one request.
	 */
	public getBankAccount(accountNumber: string): BillplzProgram<BillplzBankAccount> {
		return this.json("getBankAccount", HttpClientRequest.get(`/v3/bank_verification_services/${segment(accountNumber)}`), BillplzBankAccountSchema);
	}

	/**
	 * Registers a bank account for direct verification (about three working days). `POST /v3/bank_verification_services`.
	 *
	 * **How to use:** `api.createBankAccount({ name, id_no, acc_no, code: "MBBEMYKL" })`.
	 * **Where to use:** before the first payout to a recipient.
	 * **Design:** SRP — shapes one request.
	 */
	public createBankAccount(input: BillplzBankAccountInput): BillplzProgram<BillplzBankAccount> {
		return this.json("createBankAccount", withJsonBody(HttpClientRequest.post("/v3/bank_verification_services"), input), BillplzBankAccountSchema);
	}

	/**
	 * Creates a payout collection. `POST /v4/mass_payment_instruction_collections`.
	 *
	 * **How to use:** `api.createPayoutCollection("Vendor payouts")`.
	 * **Where to use:** set-up; payouts are made inside one.
	 * **Design:** SRP — shapes one request.
	 */
	public createPayoutCollection(title: string): BillplzProgram<BillplzPayoutCollection> {
		return this.json("createPayoutCollection", withJsonBody(HttpClientRequest.post("/v4/mass_payment_instruction_collections"), { title }), BillplzPayoutCollectionSchema);
	}

	/**
	 * Reads one payout collection. `GET /v4/mass_payment_instruction_collections/{id}`.
	 *
	 * **How to use:** `api.getPayoutCollection(id)`.
	 * **Where to use:** payout reporting.
	 * **Design:** SRP — shapes one request.
	 */
	public getPayoutCollection(id: string): BillplzProgram<BillplzPayoutCollection> {
		return this.json("getPayoutCollection", HttpClientRequest.get(`/v4/mass_payment_instruction_collections/${segment(id)}`), BillplzPayoutCollectionSchema);
	}

	/**
	 * Pays a verified bank account (`total` in sen, within the account's payout limit). `POST /v4/mass_payment_instructions`.
	 *
	 * **How to use:** `api.createPayout({ mass_payment_instruction_collection_id, bank_code, bank_account_number, identity_number, name, description, total, reference_id })`.
	 * **Where to use:** vendor payouts, refunds by bank transfer; set `reference_id` so a retry cannot pay twice.
	 * **Design:** SRP — shapes one request.
	 */
	public createPayout(input: BillplzPayoutInput): BillplzProgram<BillplzPayout> {
		return this.json("createPayout", withJsonBody(HttpClientRequest.post("/v4/mass_payment_instructions"), input), BillplzPayoutSchema);
	}

	/**
	 * Reads one payout (rate-limited: prefer its signed callback). `GET /v4/mass_payment_instructions/{id}`.
	 *
	 * **How to use:** `api.getPayout(payoutId)`.
	 * **Where to use:** payout reconciliation.
	 * **Design:** SRP — shapes one request.
	 */
	public getPayout(id: string): BillplzProgram<BillplzPayout> {
		return this.json("getPayout", HttpClientRequest.get(`/v4/mass_payment_instructions/${segment(id)}`), BillplzPayoutSchema);
	}

	/**
	 * Creates a Senangpay card token; send the holder to its 3-D Secure page. `POST /v4/cards`.
	 *
	 * **How to use:** `api.createCard({ name, email, phone, callback_url })`.
	 * **Where to use:** saving a card for later charges.
	 * **Design:** SRP — shapes one request.
	 */
	public createCard(input: BillplzCardInput): BillplzProgram<BillplzCard> {
		return this.json("createCard", withJsonBody(HttpClientRequest.post("/v4/cards"), input), BillplzCardSchema);
	}

	/**
	 * Deletes a Senangpay card token. `DELETE /v4/cards/{id}` with the token.
	 *
	 * **How to use:** `api.deleteCard(cardId, token)`.
	 * **Where to use:** removing a saved card.
	 * **Design:** SRP — shapes one request; nothing to read back.
	 */
	public deleteCard(cardId: string, token: string): BillplzProgram<void> {
		return this.acknowledged("deleteCard", withJsonBody(DELETE(`/v4/cards/${segment(cardId)}`), { token }));
	}

	/**
	 * Pays a bill by charging a Senangpay card token. `POST /v4/bills/{id}/charge`.
	 *
	 * **How to use:** `api.chargeCard(billId, { card_id, token })`.
	 * **Where to use:** one-click and recurring charges (the bill needs an email and a mobile number).
	 * **Design:** SRP — shapes one request.
	 */
	public chargeCard(billId: string, input: BillplzCardChargeInput): BillplzProgram<BillplzCardCharge> {
		return this.json("chargeCard", withJsonBody(HttpClientRequest.post(`/v4/bills/${segment(billId)}/charge`), input), BillplzCardChargeSchema);
	}

	/**
	 * Holds a bill's amount on a Senangpay card token, to capture later. `POST /v4/bills/{id}/preauth`.
	 *
	 * **How to use:** `api.preauthorizeCard(billId, { card_id, token })`; keep the answer's `preauth_id`.
	 * **Where to use:** deposits and pay-on-delivery.
	 * **Design:** SRP — shapes one request.
	 */
	public preauthorizeCard(billId: string, input: BillplzCardChargeInput): BillplzProgram<BillplzCardCharge> {
		return this.json("preauthorizeCard", withJsonBody(HttpClientRequest.post(`/v4/bills/${segment(billId)}/preauth`), input), BillplzCardChargeSchema);
	}

	/**
	 * Captures a pre-authorisation. `POST /v4/bills/{id}/preauth_capture`.
	 *
	 * **How to use:** `api.capturePreauthorization(billId, { card_id, token, preauth_id })`.
	 * **Where to use:** completing a held charge.
	 * **Design:** SRP — shapes one request.
	 */
	public capturePreauthorization(billId: string, input: BillplzPreauthCaptureInput): BillplzProgram<BillplzCardCharge> {
		return this.json("capturePreauthorization", withJsonBody(HttpClientRequest.post(`/v4/bills/${segment(billId)}/preauth_capture`), input), BillplzCardChargeSchema);
	}

	/**
	 * Creates an OCBC card token; send the holder to `authentication_redirect_url`. `POST /v4/ocbc_cards`.
	 *
	 * **How to use:** `api.createOcbcCard({ card_number, expiry_month: "05", expiry_year: "29", cvv, callback_url })`.
	 * **Where to use:** merchants with an OCBC business account and PCI DSS scope.
	 * **Design:** SRP — shapes one request.
	 */
	public createOcbcCard(input: BillplzOcbcCardInput): BillplzProgram<BillplzCard> {
		return this.json("createOcbcCard", withJsonBody(HttpClientRequest.post("/v4/ocbc_cards"), input), BillplzCardSchema);
	}

	/**
	 * Deletes an OCBC card token. `DELETE /v4/ocbc_cards/{id}` with the token.
	 *
	 * **How to use:** `api.deleteOcbcCard(cardId, token)`.
	 * **Where to use:** removing a saved card.
	 * **Design:** SRP — shapes one request; nothing to read back.
	 */
	public deleteOcbcCard(cardId: string, token: string): BillplzProgram<void> {
		return this.acknowledged("deleteOcbcCard", withJsonBody(DELETE(`/v4/ocbc_cards/${segment(cardId)}`), { token }));
	}

	/**
	 * Pays a bill by charging an OCBC card token. `POST /v4/bills/{id}/ocbc_charge`.
	 *
	 * **How to use:** `api.chargeOcbcCard(billId, { card_id, token })`.
	 * **Where to use:** one-click and recurring charges.
	 * **Design:** SRP — shapes one request.
	 */
	public chargeOcbcCard(billId: string, input: BillplzCardChargeInput): BillplzProgram<BillplzCardCharge> {
		return this.json("chargeOcbcCard", withJsonBody(HttpClientRequest.post(`/v4/bills/${segment(billId)}/ocbc_charge`), input), BillplzCardChargeSchema);
	}
}
