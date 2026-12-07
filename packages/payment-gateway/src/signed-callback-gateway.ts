import type { WebhookSignatureVerifier } from "@kit/signature";

import type { GatewayName } from "./contracts/index";
import type {
	CheckoutRequest,
	CheckoutSession,
	GatewayCallback,
	GatewayCallbackEnvelope,
	GatewayPaymentUpdate,
	PaymentGatewayPort,
	RefundOutcome,
} from "./payment-gateway.port";

/**
 * The part every adapter shares: it is keyed with its callback verifier and answers `verifyCallback` from it, the
 * same check `readCallback` starts with. Subclasses add the gateway's own calls and callback reading.
 *
 * **How to use:** `class AcmePaymentGateway extends SignedCallbackGateway { … }`, calling
 * `super(new HmacSha256HeaderVerifier(scheme, secret))` and implementing the abstract members.
 * **Where to use:** every `PaymentGatewayPort` adapter (the three provider kits and the fake).
 * **Design:** Template Method / Inheritance — the shared verification is written once (DRY) and subclasses fill in the
 * rest; LSP — every subclass is a full `PaymentGatewayPort`; Encapsulation — the verifier is fixed at construction.
 */
export abstract class SignedCallbackGateway implements PaymentGatewayPort {
	public abstract readonly name: GatewayName;

	/**
	 * Keeps the verifier that checks this gateway's callbacks.
	 *
	 * **How to use:** `super(verifier)` from the subclass constructor.
	 * **Where to use:** adapter constructors only.
	 * **Design:** DIP — any `WebhookSignatureVerifier` scheme; the subclass picks it.
	 */
	protected constructor(
		/** The keyed check of this gateway's callbacks; also handed to a product's inbound-webhook route. */
		public readonly callbackVerifier: WebhookSignatureVerifier,
	) {}

	/**
	 * Whether the callback's signature is genuine.
	 *
	 * **How to use:** `if (!gateway.verifyCallback(callback)) answer401();`.
	 * **Where to use:** before trusting any field of a callback.
	 * **Design:** SRP — delegates to the verifier; written once for every adapter (DRY).
	 */
	public verifyCallback(callback: GatewayCallback): boolean {
		return this.callbackVerifier.verify(callback).verdict === "VALID";
	}

	public abstract createCheckout(request: CheckoutRequest): Promise<CheckoutSession>;
	public abstract fetchStatus(providerPaymentId: string): Promise<GatewayPaymentUpdate>;
	public abstract refund(providerPaymentId: string, amountMinor: number): Promise<RefundOutcome>;
	public abstract readCallback(callback: GatewayCallback): Promise<GatewayPaymentUpdate | null>;
	public abstract concernsPayment(callback: GatewayCallback): boolean;
	public abstract callbackEnvelope(callback: GatewayCallback): GatewayCallbackEnvelope;
}
