import type { GatewayCurrency, GatewayName, GatewayPaymentStatus } from "./contracts/index";

// The provider-neutral payment port (ADR 020), split by capability (ISP): a caller that only reads callbacks depends on
// `PaymentCallbackPort`, one that only opens checkouts on `CheckoutPort`. `PaymentGatewayPort` is all of them, what a
// full adapter (`@kit/billplz`, `@kit/chip`, `@kit/hitpay`, the fake in `./testing`) implements. Nothing outside an
// adapter sees a gateway's request shapes, ids' meaning or signature scheme.

/** What the platform asks a gateway to take. */
export interface CheckoutRequest {
	/** The platform's payment id: sent as the gateway's reference, so a callback can be matched to it. */
	readonly paymentId: string;
	readonly amountMinor: number;
	readonly currency: GatewayCurrency;
	readonly description: string;
	readonly payerName: string;
	readonly payerEmail: string;
	/** Where the payer's browser returns after checkout. */
	readonly returnUrl: string;
	/**
	 * Where the gateway posts its server-to-server callback. HitPay ignores it: its webhook URL is registered in
	 * its dashboard (its per-request `webhook` field is deprecated).
	 */
	readonly callbackUrl: string;
}

/** A checkout the gateway opened. */
export interface CheckoutSession {
	readonly providerPaymentId: string;
	/** Where to send the payer. */
	readonly checkoutUrl: string;
}

/** A gateway's news about one payment, already mapped to the package's statuses. */
export interface GatewayPaymentUpdate {
	readonly providerPaymentId: string;
	/** The platform's payment id, when the gateway echoes the reference back. */
	readonly paymentId: string | null;
	readonly status: GatewayPaymentStatus;
	/** The gateway's own status word, kept for the payment's event log. */
	readonly providerStatus: string;
	readonly amountMinor: number | null;
}

/** An inbound callback exactly as it arrived: the raw body (signatures cover the bytes) and the headers. */
export interface GatewayCallback {
	readonly rawBody: Buffer;
	readonly headers: Readonly<Record<string, string | undefined>>;
}

/**
 * Which delivery a verified callback is, from its signed fields only: an id a redelivery repeats and a new delivery
 * never does, and the gateway's name for the event. Either is null when the callback does not carry it.
 */
export interface GatewayCallbackEnvelope {
	readonly deliveryId: string | null;
	readonly eventType: string | null;
}

/** The answer to a refund request. */
export type RefundOutcome =
	| { readonly kind: "refunded" }
	/** The gateway accepted it; the final answer comes in a later callback. */
	| { readonly kind: "pending" }
	/** This gateway can't refund through its API (Billplz): refund in its dashboard. */
	| { readonly kind: "unsupported" };

/** Opening a checkout. */
export interface CheckoutPort {
	createCheckout(request: CheckoutRequest): Promise<CheckoutSession>;
}

/** Reading a payment's status from the gateway (reconciliation, and after a return redirect). */
export interface PaymentStatusPort {
	fetchStatus(providerPaymentId: string): Promise<GatewayPaymentUpdate>;
}

/** Refunding a payment, fully or partly. */
export interface RefundPort {
	refund(providerPaymentId: string, amountMinor: number): Promise<RefundOutcome>;
}

/** Receiving the gateway's signed callbacks. */
export interface PaymentCallbackPort {
	/**
	 * Verifies a callback's signature and reads it. `null` when the signature is missing or wrong: the
	 * caller answers 401 and changes nothing. Never trusts a field before the signature checked out.
	 */
	readCallback(callback: GatewayCallback): Promise<GatewayPaymentUpdate | null>;
	/** Whether the callback's signature is genuine (the same check `readCallback` starts with). */
	verifyCallback(callback: GatewayCallback): boolean;
	/**
	 * Whether a verified callback is news about a payment. A gateway whose webhook endpoint also receives other
	 * events (HitPay: payouts, orders, invoices, transfers, subscriptions) answers false for those: the caller
	 * acknowledges and records them and changes no payment, instead of refusing them (a refusal is retried).
	 */
	concernsPayment(callback: GatewayCallback): boolean;
	/** Which delivery a callback is; read it only after `verifyCallback` passed. */
	callbackEnvelope(callback: GatewayCallback): GatewayCallbackEnvelope;
}

/** A full gateway adapter: every capability, and its name. */
export interface PaymentGatewayPort extends CheckoutPort, PaymentStatusPort, RefundPort, PaymentCallbackPort {
	readonly name: GatewayName;
}
