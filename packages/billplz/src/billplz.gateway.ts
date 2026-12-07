import type { VendorCallError } from "@kit/effect";
import {
	derivedDeliveryId,
	paymentGatewayErrorOf,
	SignedCallbackGateway,
	type CheckoutRequest,
	type CheckoutSession,
	type GatewayCallback,
	type GatewayCallbackEnvelope,
	type GatewayPaymentStatus,
	type GatewayPaymentUpdate,
	type PaymentGatewayError,
	type RefundOutcome,
} from "@kit/payment-gateway";
import { formFields } from "@kit/signature";
import type { Layer } from "effect";
import type { HttpClient } from "effect/http";
import { z } from "zod";

import type { BillplzApi, BillplzProgram } from "./billplz-api";
import { BillplzClient } from "./billplz-client";
import type { BillplzOptionsInput } from "./billplz-options";
import { BillplzSignatureVerifier } from "./billplz-signature";

/** The label the platform's payment id is filed under on a bill. */
const PAYMENT_REFERENCE_LABEL = "Payment";
/** The port's error for Billplz's vendor errors. */
const toGatewayError = paymentGatewayErrorOf("BILLPLZ");

/** The fields of a bill callback the adapter reads (all signed). */
const BillplzCallbackSchema = z.object({
	id: z.string().min(1),
	paid: z.enum(["true", "false"]),
	state: z.string(),
	amount: z.coerce.number().int(),
});

/**
 * Billplz's bill state → the package's. A bill is paid, still due (a failed attempt leaves it due), or deleted.
 *
 * **How to use:** `billplzStatusOf(bill.paid, bill.state)`.
 * **Where to use:** mapping a bill to `GatewayPaymentUpdate`.
 * **Design:** SRP — one mapping; every unknown state stays PENDING (fail safe).
 */
export function billplzStatusOf(paid: boolean, state: string): GatewayPaymentStatus {
	if (paid) {
		return "PAID";
	}
	return state === "deleted" ? "CANCELLED" : "PENDING";
}

/**
 * A Billplz callback's identity: `id:state:paid:paid_at` from the signed form fields (`paid_at` is empty until paid),
 * named after its state.
 *
 * **How to use:** `billplzCallbackEnvelope(callback)` after `verifyCallback`.
 * **Where to use:** a product's inbound-webhook de-duplication.
 * **Design:** SRP — derives the identity only; total (a body without the fields has no delivery id).
 */
export function billplzCallbackEnvelope(callback: GatewayCallback): GatewayCallbackEnvelope {
	const fields = formFields(callback.rawBody);
	const state = fields.get("state");
	return { deliveryId: derivedDeliveryId([fields.get("id"), state, fields.get("paid")], [fields.get("paid_at")]), eventType: state ?? null };
}

/**
 * Billplz behind the provider-neutral `PaymentGatewayPort` (ADR 020): a checkout is a bill in the configured
 * collection, its callback is a form verified by X Signature, and refunds are made in Billplz's dashboard (Billplz has
 * no refund API; a bank-transfer refund is a payout through {@link BillplzPaymentGateway.client}).
 *
 * **How to use:** `new BillplzPaymentGateway({ apiKey, collectionId, xSignatureKey, sandbox })`, optionally with a
 * transport layer; register it in the product's provider registry and `dispose()` it on shutdown.
 * **Where to use:** a product's payments context, wherever it takes any `PaymentGatewayPort`.
 * **Design:** Adapter — maps the port onto {@link BillplzApi}; Inheritance — signature checks from
 * `SignedCallbackGateway`; LSP — passes the shared gateway contract; Composition — holds a {@link BillplzClient}.
 */
export class BillplzPaymentGateway extends SignedCallbackGateway {
	public readonly name = "BILLPLZ";
	/** The kit's full client, for everything beyond the port (payouts, cards, collections, banks, …). */
	public readonly client: BillplzClient;

	/**
	 * Builds the client and the X Signature verifier.
	 *
	 * **How to use:** `new BillplzPaymentGateway(options, transport)`; omit the transport in production.
	 * **Where to use:** the product's provider registry.
	 * **Design:** DIP — the transport is injectable.
	 */
	public constructor(input: BillplzOptionsInput, transport: Layer.Layer<HttpClient.HttpClient> | null = null) {
		const client = new BillplzClient(input, transport);
		super(new BillplzSignatureVerifier(client.options.xSignatureKey));
		this.client = client;
	}

	/**
	 * Opens a bill in the configured collection, the payment id filed as its first reference.
	 *
	 * **How to use:** `await gateway.createCheckout(request)`; send the payer to `checkoutUrl`.
	 * **Where to use:** the product's payment creation.
	 * **Design:** SRP — maps the port's request to Billplz's and back.
	 */
	public async createCheckout(request: CheckoutRequest): Promise<CheckoutSession> {
		const bill = await this.call((api) =>
			api.createBill({
				collection_id: this.client.options.collectionId,
				email: request.payerEmail,
				name: request.payerName,
				amount: request.amountMinor,
				description: request.description,
				callback_url: request.callbackUrl,
				redirect_url: request.returnUrl,
				reference_1_label: PAYMENT_REFERENCE_LABEL,
				reference_1: request.paymentId,
			}),
		);
		return { providerPaymentId: bill.id, checkoutUrl: bill.url };
	}

	/**
	 * Reads the bill's status.
	 *
	 * **How to use:** `await gateway.fetchStatus(billId)`.
	 * **Where to use:** reconciliation and return redirects.
	 * **Design:** SRP — one read, one projection.
	 */
	public async fetchStatus(providerPaymentId: string): Promise<GatewayPaymentUpdate> {
		const bill = await this.call((api) => api.getBill(providerPaymentId));
		return {
			providerPaymentId: bill.id,
			paymentId: bill.reference_1 ?? null,
			status: billplzStatusOf(bill.paid, bill.state),
			providerStatus: bill.state,
			amountMinor: bill.amount,
		};
	}

	/**
	 * Billplz cannot refund through its API: the product shows "refund in the Billplz dashboard".
	 *
	 * **How to use:** `await gateway.refund(id, amount)` answers `{ kind: "unsupported" }`.
	 * **Where to use:** the product's refund flow.
	 * **Design:** LSP — answers the port's own "unsupported" outcome instead of failing.
	 */
	public refund(): Promise<RefundOutcome> {
		return Promise.resolve({ kind: "unsupported" });
	}

	/**
	 * Billplz's callback URL receives bill news only.
	 *
	 * **How to use:** `gateway.concernsPayment(callback)`.
	 * **Where to use:** the product's callback reception.
	 * **Design:** LSP — answers like a gateway whose endpoint receives payment news only.
	 */
	public concernsPayment(_callback: GatewayCallback): boolean {
		return true;
	}

	/**
	 * The callback's identity, from {@link billplzCallbackEnvelope}.
	 *
	 * **How to use:** `gateway.callbackEnvelope(callback)` after `verifyCallback`.
	 * **Where to use:** de-duplicating deliveries.
	 * **Design:** SRP — delegates to the pure function (DRY with the product's webhook profile).
	 */
	public callbackEnvelope(callback: GatewayCallback): GatewayCallbackEnvelope {
		return billplzCallbackEnvelope(callback);
	}

	/**
	 * Verifies and reads a bill callback; null when unsigned, wrongly signed, or not a bill.
	 *
	 * **How to use:** `await gateway.readCallback(callback)`.
	 * **Where to use:** the product's callback reception.
	 * **Design:** SRP — verification first, then one schema read; never trusts a field before the signature.
	 */
	public readCallback(callback: GatewayCallback): Promise<GatewayPaymentUpdate | null> {
		if (!this.verifyCallback(callback)) {
			return Promise.resolve(null);
		}
		const parsed = BillplzCallbackSchema.safeParse(Object.fromEntries(formFields(callback.rawBody)));
		if (!parsed.success) {
			return Promise.resolve(null);
		}
		const { id, paid, state, amount } = parsed.data;
		return Promise.resolve({ providerPaymentId: id, paymentId: null, status: billplzStatusOf(paid === "true", state), providerStatus: state, amountMinor: amount });
	}

	/**
	 * Releases the client's connection pool.
	 *
	 * **How to use:** `await gateway.dispose()`.
	 * **Where to use:** application shutdown.
	 * **Design:** Encapsulation — forwards to the client's lifecycle.
	 */
	public dispose(): Promise<void> {
		return this.client.dispose();
	}

	/**
	 * Runs one Billplz program, a failure rejecting as the port's `PaymentGatewayError`.
	 *
	 * **Design:** SRP — the one error mapping of this adapter (DRY across its methods).
	 */
	private call<TValue>(use: (api: BillplzApi) => BillplzProgram<TValue>): Promise<TValue> {
		return this.client.runWith(use, (error: VendorCallError): PaymentGatewayError => toGatewayError(error));
	}
}
