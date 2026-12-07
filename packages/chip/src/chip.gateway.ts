import type { VendorCallError } from "@kit/effect";
import {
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
import type { Layer } from "effect";
import type { HttpClient } from "effect/http";

import { ChipClient } from "./chip-clients";
import type { ChipCollectApi, ChipProgram } from "./chip-collect-api";
import type { ChipOptionsInput } from "./chip-options";
import { ChipPurchaseSchema, type ChipPurchase } from "./chip-schemas";
import { chipCallbackEnvelope, chipCollectVerifier, chipStatusOf } from "./chip-webhooks";

/** The refund answer's status when the acquirer is still processing it. */
const PENDING_REFUND = "pending_refund";
/** The port's error for CHIP's vendor errors. */
const toGatewayError = paymentGatewayErrorOf("CHIP");

/**
 * A purchase as the port's update.
 *
 * **Design:** SRP — one projection shared by status reads and callbacks (DRY).
 */
function toUpdate(purchase: ChipPurchase): GatewayPaymentUpdate {
	return {
		providerPaymentId: purchase.id,
		paymentId: purchase.reference ?? null,
		status: chipStatusOf(purchase.status),
		providerStatus: purchase.status,
		amountMinor: purchase.purchase?.total ?? null,
	};
}

/**
 * CHIP Collect behind the provider-neutral `PaymentGatewayPort` (ADR 020): a checkout is a purchase of one product,
 * its success callback is verified with the company public key, and refunds go through the API. The full CHIP Collect
 * API stays reachable through {@link ChipPaymentGateway.client}.
 *
 * **How to use:** `new ChipPaymentGateway({ secretKey, brandId, publicKeyPem })`, optionally with a transport layer;
 * register it in the product's provider registry and `dispose()` it on shutdown.
 * **Where to use:** a product's payments context, wherever it takes any `PaymentGatewayPort`.
 * **Design:** Adapter — maps the port onto {@link ChipCollectApi}; Inheritance — signature checks from
 * `SignedCallbackGateway`; LSP — passes the shared gateway contract; Composition — holds a {@link ChipClient}.
 */
export class ChipPaymentGateway extends SignedCallbackGateway {
	public readonly name = "CHIP";
	/** The kit's full Collect client (clients, stored cards, webhooks, statements, …). */
	public readonly client: ChipClient;

	/**
	 * Builds the client and the `X-Signature` verifier keyed with the company public key.
	 *
	 * **How to use:** `new ChipPaymentGateway(options, transport)`; omit the transport in production.
	 * **Where to use:** the product's provider registry.
	 * **Design:** DIP — the transport is injectable.
	 */
	public constructor(input: ChipOptionsInput, transport: Layer.Layer<HttpClient.HttpClient> | null = null) {
		const client = new ChipClient(input, transport);
		super(chipCollectVerifier(client.options.publicKeyPem));
		this.client = client;
	}

	/**
	 * Opens a purchase of one product (the description), the payment id as its reference; every redirect returns to the
	 * product's return URL and the success callback goes to its callback URL.
	 *
	 * **How to use:** `await gateway.createCheckout(request)`; send the payer to `checkoutUrl`.
	 * **Where to use:** the product's payment creation.
	 * **Design:** SRP — maps the port's request to CHIP's and back.
	 */
	public async createCheckout(request: CheckoutRequest): Promise<CheckoutSession> {
		const purchase = await this.call((api) =>
			api.createPurchase({
				brand_id: this.client.options.brandId,
				reference: request.paymentId,
				client: { email: request.payerEmail, full_name: request.payerName },
				purchase: { currency: request.currency, products: [{ name: request.description, price: request.amountMinor }] },
				success_redirect: request.returnUrl,
				failure_redirect: request.returnUrl,
				cancel_redirect: request.returnUrl,
				success_callback: request.callbackUrl,
			}),
		);
		if (purchase.checkout_url === undefined || purchase.checkout_url === null) {
			throw new PaymentGatewayError("CHIP", "no checkout_url");
		}
		return { providerPaymentId: purchase.id, checkoutUrl: purchase.checkout_url };
	}

	/**
	 * Reads the purchase's status.
	 *
	 * **How to use:** `await gateway.fetchStatus(purchaseId)`.
	 * **Where to use:** reconciliation and return redirects.
	 * **Design:** SRP — one read, one projection.
	 */
	public async fetchStatus(providerPaymentId: string): Promise<GatewayPaymentUpdate> {
		return toUpdate(await this.call((api) => api.getPurchase(providerPaymentId)));
	}

	/**
	 * Refunds `amountMinor` of the purchase: done, or pending while a slow acquirer processes it.
	 *
	 * **How to use:** `await gateway.refund(purchaseId, amountMinor)`.
	 * **Where to use:** the product's refund flow.
	 * **Design:** SRP — one call; the answer's status decides the outcome.
	 */
	public async refund(providerPaymentId: string, amountMinor: number): Promise<RefundOutcome> {
		const answer = await this.call((api) => api.refundPurchase(providerPaymentId, amountMinor));
		return answer.status === PENDING_REFUND ? { kind: "pending" } : { kind: "refunded" };
	}

	/**
	 * CHIP's per-purchase success callback carries purchase news only.
	 *
	 * **How to use:** `gateway.concernsPayment(callback)`.
	 * **Where to use:** the product's callback reception.
	 * **Design:** LSP — answers like a gateway whose endpoint receives payment news only.
	 */
	public concernsPayment(_callback: GatewayCallback): boolean {
		return true;
	}

	/**
	 * The callback's identity, from {@link chipCallbackEnvelope}.
	 *
	 * **How to use:** `gateway.callbackEnvelope(callback)` after `verifyCallback`.
	 * **Where to use:** de-duplicating deliveries.
	 * **Design:** SRP — delegates to the pure function (DRY with the product's webhook profile).
	 */
	public callbackEnvelope(callback: GatewayCallback): GatewayCallbackEnvelope {
		return chipCallbackEnvelope(callback);
	}

	/**
	 * Verifies and reads a success callback (the purchase as JSON); null when unsigned, wrongly signed, or not a purchase.
	 *
	 * **How to use:** `await gateway.readCallback(callback)`.
	 * **Where to use:** the product's callback reception.
	 * **Design:** SRP — verification first, then one schema read; never trusts a field before the signature.
	 */
	public readCallback(callback: GatewayCallback): Promise<GatewayPaymentUpdate | null> {
		if (!this.verifyCallback(callback)) {
			return Promise.resolve(null);
		}
		const parsed = ChipPurchaseSchema.safeParse(parseJsonBody(callback.rawBody.toString("utf8")));
		return Promise.resolve(parsed.success ? toUpdate(parsed.data) : null);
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
	 * Runs one CHIP program, a failure rejecting as the port's `PaymentGatewayError`.
	 *
	 * **Design:** SRP — the one error mapping of this adapter (DRY across its methods).
	 */
	private call<TValue>(use: (api: ChipCollectApi) => ChipProgram<TValue>): Promise<TValue> {
		return this.client.runWith(use, (error: VendorCallError): PaymentGatewayError => toGatewayError(error));
	}
}
