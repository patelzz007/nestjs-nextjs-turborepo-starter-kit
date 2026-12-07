import { HmacSha256HeaderVerifier, hmacSha256HeaderSignature, type HmacSha256HeaderScheme } from "@kit/signature";
import { z } from "zod";

import { derivedDeliveryId, NO_ENVELOPE } from "../callback-envelope";
import { GatewayPaymentStatusSchema, type GatewayPaymentStatus } from "../contracts/index";
import { PaymentGatewayError } from "../payment-gateway-error";
import type { CheckoutRequest, CheckoutSession, GatewayCallback, GatewayCallbackEnvelope, GatewayPaymentUpdate, RefundOutcome } from "../payment-gateway.port";
import { parseJsonBody } from "../provider-http";
import { SignedCallbackGateway } from "../signed-callback-gateway";

// The deterministic gateway for tests and local development (ADR 020): checkouts live in memory, the checkout
// URL points at the platform's own return URL, and callbacks are JSON signed with HMAC-SHA256 (hex) in
// `x-fake-signature` with a configured secret. It passes the same contract checks as Billplz, CHIP and HitPay.

/** Where the fake gateway signs its callbacks: the bare hex HMAC-SHA256 of the raw body. */
export const FAKE_SIGNATURE_SCHEME: HmacSha256HeaderScheme = { header: "x-fake-signature", prefix: "" };

const FakeCallbackSchema = z.object({ id: z.string().min(1), reference: z.string().nullable(), status: GatewayPaymentStatusSchema, amount: z.number().int() });
const FakeCallbackEnvelopeSchema = z.object({ id: z.string(), status: z.string() });

interface FakePayment {
	readonly paymentId: string;
	readonly amountMinor: number;
	status: GatewayPaymentStatus;
}

/**
 * A fake callback's identity: `id:status`, named after the status.
 *
 * **How to use:** `fakeCallbackEnvelope(callback)` after the signature checked out.
 * **Where to use:** a product's inbound-webhook profile for the fake gateway.
 * **Design:** SRP — reads the signed body only; total (a body that is not a fake callback has no envelope).
 */
export function fakeCallbackEnvelope(callback: GatewayCallback): GatewayCallbackEnvelope {
	const parsed = FakeCallbackEnvelopeSchema.safeParse(parseJsonBody(callback.rawBody.toString("utf8")));
	return parsed.success ? { deliveryId: derivedDeliveryId([parsed.data.id, parsed.data.status]), eventType: parsed.data.status } : NO_ENVELOPE;
}

/**
 * An in-memory gateway: checkouts open instantly, statuses change only when a test (or local developer) produces a
 * signed callback with {@link FakePaymentGateway.signedCallback}, and refunds always succeed.
 *
 * **How to use:** `new FakePaymentGateway(secret)`; subclass it and override `refund` to model a gateway that refunds
 * later or only in its dashboard.
 * **Where to use:** tests and local development; never in production configuration.
 * **Design:** LSP — a full `PaymentGatewayPort` (it passes `verifyGatewayContract` like the real adapters); Inheritance —
 * the shared verification comes from {@link SignedCallbackGateway}; Encapsulation — payments live in a private map.
 */
export class FakePaymentGateway extends SignedCallbackGateway {
	public readonly name = "FAKE";
	private readonly _payments = new Map<string, FakePayment>();

	/**
	 * Keys the fake's callback signature.
	 *
	 * **How to use:** `new FakePaymentGateway("fake-secret")`.
	 * **Where to use:** test set-up and the product's provider registry (when the fake is configured).
	 * **Design:** DIP — the verifier is the same HMAC scheme a real adapter would use.
	 */
	public constructor(private readonly _secret: string) {
		super(new HmacSha256HeaderVerifier(FAKE_SIGNATURE_SCHEME, _secret));
	}

	/**
	 * Opens a checkout whose URL is the product's own return URL, marked with the fake payment id.
	 *
	 * **How to use:** `await fake.createCheckout(request)`.
	 * **Where to use:** wherever a real adapter would open a checkout.
	 * **Design:** SRP — records the payment and builds the URL.
	 */
	public createCheckout(request: CheckoutRequest): Promise<CheckoutSession> {
		// Named after the payment itself: unique across restarts. A counter started again at fake_1 with every new
		// API process, colliding with the payments an earlier process had already stored (provider ids are unique).
		const providerPaymentId = `fake_${request.paymentId}`;
		this._payments.set(providerPaymentId, { paymentId: request.paymentId, amountMinor: request.amountMinor, status: "PENDING" });
		const checkoutUrl = new URL(request.returnUrl);
		checkoutUrl.searchParams.set("fake_payment", providerPaymentId);
		return Promise.resolve({ providerPaymentId, checkoutUrl: checkoutUrl.toString() });
	}

	/**
	 * The payment's current status; an unknown id rejects like a real gateway call.
	 *
	 * **How to use:** `await fake.fetchStatus(providerPaymentId)`.
	 * **Where to use:** reconciliation paths under test.
	 * **Design:** SRP — reads the map; the failure happens inside the promise, as a real call's would.
	 */
	public fetchStatus(providerPaymentId: string): Promise<GatewayPaymentUpdate> {
		return Promise.resolve().then((): GatewayPaymentUpdate => {
			const payment = this.require(providerPaymentId);
			return { providerPaymentId, paymentId: payment.paymentId, status: payment.status, providerStatus: payment.status, amountMinor: payment.amountMinor };
		});
	}

	/**
	 * Refunds the payment at once.
	 *
	 * **How to use:** `await fake.refund(providerPaymentId)`; override it in a subclass for other refund behaviours.
	 * **Where to use:** refund paths under test.
	 * **Design:** OCP — subclasses change the outcome without editing this class.
	 */
	public refund(providerPaymentId: string): Promise<RefundOutcome> {
		return Promise.resolve().then((): RefundOutcome => {
			this.require(providerPaymentId).status = "REFUNDED";
			return { kind: "refunded" };
		});
	}

	/**
	 * The fake gateway's callbacks are payment news only.
	 *
	 * **How to use:** `fake.concernsPayment(callback)`.
	 * **Where to use:** the product's callback reception.
	 * **Design:** LSP — answers like a gateway whose endpoint receives payment news only.
	 */
	public concernsPayment(_callback: GatewayCallback): boolean {
		return true;
	}

	/**
	 * The callback's identity, from {@link fakeCallbackEnvelope}.
	 *
	 * **How to use:** `fake.callbackEnvelope(callback)` after `verifyCallback`.
	 * **Where to use:** the product's callback de-duplication.
	 * **Design:** SRP — delegates to the pure function (DRY with the product's webhook profile).
	 */
	public callbackEnvelope(callback: GatewayCallback): GatewayCallbackEnvelope {
		return fakeCallbackEnvelope(callback);
	}

	/**
	 * Verifies and reads a callback; null when unsigned, wrongly signed, or not a fake callback.
	 *
	 * **How to use:** `await fake.readCallback(callback)`.
	 * **Where to use:** the product's callback reception.
	 * **Design:** SRP — verification first, then one schema read; never trusts a field before the signature.
	 */
	public readCallback(callback: GatewayCallback): Promise<GatewayPaymentUpdate | null> {
		if (!this.verifyCallback(callback)) {
			return Promise.resolve(null);
		}
		const parsed = FakeCallbackSchema.safeParse(parseJsonBody(callback.rawBody.toString("utf8")));
		if (!parsed.success) {
			return Promise.resolve(null);
		}
		const { id, reference, status, amount } = parsed.data;
		return Promise.resolve({ providerPaymentId: id, paymentId: reference, status, providerStatus: status, amountMinor: amount });
	}

	/**
	 * What the fake gateway would post when the payer finishes: sets the payment's status and signs the callback.
	 *
	 * **How to use:** `await service.applyCallback(fake.signedCallback(providerPaymentId, "PAID"))`.
	 * **Where to use:** tests and the local-development "pay" button.
	 * **Design:** SRP — produces one signed callback; the signing scheme is the verifier's own.
	 */
	public signedCallback(providerPaymentId: string, status: GatewayPaymentStatus): GatewayCallback {
		const payment = this.require(providerPaymentId);
		payment.status = status;
		const rawBody = Buffer.from(JSON.stringify({ id: providerPaymentId, reference: payment.paymentId, status, amount: payment.amountMinor }));
		return { rawBody, headers: { [FAKE_SIGNATURE_SCHEME.header]: hmacSha256HeaderSignature(FAKE_SIGNATURE_SCHEME, this._secret, rawBody) } };
	}

	/**
	 * The payment, or a gateway error naming the unknown id.
	 *
	 * **Design:** SRP — one lookup shared by every method (DRY).
	 */
	private require(providerPaymentId: string): FakePayment {
		const payment = this._payments.get(providerPaymentId);
		if (payment === undefined) {
			throw new PaymentGatewayError("FAKE", `unknown payment ${providerPaymentId}`);
		}
		return payment;
	}
}
