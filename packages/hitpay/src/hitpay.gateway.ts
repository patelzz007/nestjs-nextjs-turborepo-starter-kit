import type { VendorCallError } from "@kit/effect";
import {
	decimalToMinor,
	minorToDecimal,
	parseJsonBody,
	PaymentGatewayError,
	paymentGatewayErrorOf,
	SignedCallbackGateway,
	type CheckoutRequest,
	type CheckoutSession,
	type GatewayCallback,
	type GatewayCallbackEnvelope,
	type GatewayPaymentUpdate,
	type RefundOutcome,
} from "@kit/payment-gateway";
import { HmacSha256HeaderVerifier } from "@kit/signature";
import type { Layer } from "effect";
import type { HttpClient } from "effect/http";

import type { HitpayApi, HitpayProgram } from "./hitpay-api";
import { HitpayClient } from "./hitpay-client";
import type { HitpayOptionsInput } from "./hitpay-options";
import { HitpayPaymentRequestSchema, type HitpayPaymentRequest } from "./hitpay-schemas";
import { HITPAY_SIGNATURE_SCHEME, hitpayCallbackEnvelope, hitpayEventOf, hitpayStatusOf } from "./hitpay-webhooks";

/** A charge whose money is still (at least partly) the merchant's: what a refund goes against. */
const REFUNDABLE_CHARGE_STATUSES: ReadonlySet<string> = new Set(["succeeded", "partially_refunded"]);
/** The refund status HitPay answers when the money is already back with the payer. */
const REFUND_SUCCEEDED = "succeeded";
/** The port's error for HitPay's vendor errors. */
const toGatewayError = paymentGatewayErrorOf("HITPAY");

/**
 * A HitPay amount (`"10.00"` or `10`) in minor units, or null when absent or unreadable.
 *
 * **Design:** SRP — one conversion, integer only (through `decimalToMinor`).
 */
function amountMinorOf(amount: string | number | undefined): number | null {
	return amount === undefined ? null : decimalToMinor(String(amount));
}

/**
 * A payment request as the port's update.
 *
 * **Design:** SRP — one projection shared by status reads and callbacks (DRY).
 */
function toUpdate(request: HitpayPaymentRequest): GatewayPaymentUpdate {
	return {
		providerPaymentId: request.id,
		paymentId: request.reference_number ?? null,
		status: hitpayStatusOf(request),
		providerStatus: request.status,
		amountMinor: amountMinorOf(request.amount),
	};
}

/**
 * HitPay behind the provider-neutral `PaymentGatewayPort` (ADR 020): a checkout is a payment request, a refund goes
 * against the request's succeeded charge, and webhooks are verified with the endpoint's salt. The full HitPay API stays
 * reachable through {@link HitpayPaymentGateway.client}.
 *
 * **How to use:** `new HitpayPaymentGateway({ apiKey, salt, sandbox })`, optionally with a transport layer; register it
 * in the product's provider registry and `dispose()` it on shutdown.
 * **Where to use:** a product's payments context, wherever it takes any `PaymentGatewayPort`.
 * **Design:** Adapter — maps the port onto {@link HitpayApi}; Inheritance — signature checks from
 * `SignedCallbackGateway`; LSP — passes the shared gateway contract; Composition — holds a {@link HitpayClient} rather
 * than re-implementing calls.
 */
export class HitpayPaymentGateway extends SignedCallbackGateway {
	public readonly name = "HITPAY";
	/** The kit's full client, for everything beyond the port (recurring billing, payouts, webhook endpoints, …). */
	public readonly client: HitpayClient;

	/**
	 * Builds the client and the `Hitpay-Signature` verifier keyed with the endpoint's salt.
	 *
	 * **How to use:** `new HitpayPaymentGateway(options, transport)`; omit the transport in production.
	 * **Where to use:** the product's provider registry.
	 * **Design:** DIP — the transport is injectable.
	 */
	public constructor(input: HitpayOptionsInput, transport: Layer.Layer<HttpClient.HttpClient> | null = null) {
		const client = new HitpayClient(input, transport);
		super(new HmacSha256HeaderVerifier(HITPAY_SIGNATURE_SCHEME, client.options.salt));
		this.client = client;
	}

	/**
	 * Opens a payment request. `callbackUrl` is not sent: HitPay posts to the webhook endpoints registered for the
	 * account.
	 *
	 * **How to use:** `await gateway.createCheckout(request)`; send the payer to `checkoutUrl`.
	 * **Where to use:** the product's payment creation.
	 * **Design:** SRP — maps the port's request to HitPay's and back.
	 */
	public async createCheckout(request: CheckoutRequest): Promise<CheckoutSession> {
		const created = await this.call((api) =>
			api.createPaymentRequest({
				amount: minorToDecimal(request.amountMinor),
				currency: request.currency,
				email: request.payerEmail,
				name: request.payerName,
				purpose: request.description,
				reference_number: request.paymentId,
				redirect_url: request.returnUrl,
				allow_repeated_payments: false,
			}),
		);
		if (created.url === undefined) {
			throw new PaymentGatewayError("HITPAY", "no checkout url");
		}
		return { providerPaymentId: created.id, checkoutUrl: created.url };
	}

	/**
	 * Reads the payment request's status.
	 *
	 * **How to use:** `await gateway.fetchStatus(providerPaymentId)`.
	 * **Where to use:** reconciliation and return redirects.
	 * **Design:** SRP — one read, one projection.
	 */
	public async fetchStatus(providerPaymentId: string): Promise<GatewayPaymentUpdate> {
		return toUpdate(await this.call((api) => api.getPaymentRequest(providerPaymentId)));
	}

	/**
	 * Refunds `amountMinor` of the payment request's succeeded charge (HitPay refunds charges, not requests).
	 *
	 * **How to use:** `await gateway.refund(providerPaymentId, amountMinor)`.
	 * **Where to use:** the product's refund flow.
	 * **Design:** SRP — finds the charge, then refunds it; a request without a refundable charge is a gateway error.
	 */
	public async refund(providerPaymentId: string, amountMinor: number): Promise<RefundOutcome> {
		const request = await this.call((api) => api.getPaymentRequest(providerPaymentId));
		const charge = (request.payments ?? []).find((candidate): boolean => REFUNDABLE_CHARGE_STATUSES.has(candidate.status));
		if (charge === undefined) {
			throw new PaymentGatewayError("HITPAY", "no succeeded charge to refund");
		}
		const refund = await this.call((api) => api.createRefund({ payment_id: charge.id, amount: minorToDecimal(amountMinor) }));
		return refund.status === REFUND_SUCCEEDED ? { kind: "refunded" } : { kind: "pending" };
	}

	/**
	 * The callback's identity, from {@link hitpayCallbackEnvelope}.
	 *
	 * **How to use:** `gateway.callbackEnvelope(callback)` after `verifyCallback`.
	 * **Where to use:** de-duplicating deliveries.
	 * **Design:** SRP — delegates to the pure function (DRY with the product's webhook profile).
	 */
	public callbackEnvelope(callback: GatewayCallback): GatewayCallbackEnvelope {
		return hitpayCallbackEnvelope(callback);
	}

	/**
	 * A payment request's own events, and a charge that paid a payment request (its refunds included).
	 *
	 * **How to use:** `if (!gateway.concernsPayment(callback)) acknowledgeAndRecord();`.
	 * **Where to use:** the product's callback reception, after verification.
	 * **Design:** SRP — delegates to {@link hitpayEventOf}.
	 */
	public concernsPayment(callback: GatewayCallback): boolean {
		return hitpayEventOf(callback).kind !== "other";
	}

	/**
	 * A payment request's event is read from its body. A charge event (`charge.created`, `charge.updated`: a payment,
	 * or a refund made in HitPay's dashboard) carries the charge, not the request, so the request's status is read
	 * from HitPay instead: the answer is authoritative, and a dashboard refund reaches the payment this way.
	 *
	 * **How to use:** `await gateway.readCallback(callback)`; null means refuse (or ignore, for non-payment events).
	 * **Where to use:** the product's callback reception.
	 * **Design:** SRP — verification first, then one reading per event kind; never trusts a field before the signature.
	 */
	public readCallback(callback: GatewayCallback): Promise<GatewayPaymentUpdate | null> {
		if (!this.verifyCallback(callback)) {
			return Promise.resolve(null);
		}
		const event = hitpayEventOf(callback);
		switch (event.kind) {
			case "payment_request": {
				const parsed = HitpayPaymentRequestSchema.safeParse(parseJsonBody(callback.rawBody.toString("utf8")));
				return Promise.resolve(parsed.success ? toUpdate(parsed.data) : null);
			}
			case "charge_of_payment_request":
				return this.fetchStatus(event.paymentRequestId);
			case "other":
				return Promise.resolve(null);
		}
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
	 * Runs one HitPay program, a failure rejecting as the port's `PaymentGatewayError`.
	 *
	 * **Design:** SRP — the one error mapping of this adapter (DRY across its methods).
	 */
	private call<TValue>(use: (api: HitpayApi) => HitpayProgram<TValue>): Promise<TValue> {
		return this.client.runWith(use, (error: VendorCallError): PaymentGatewayError => toGatewayError(error));
	}
}
