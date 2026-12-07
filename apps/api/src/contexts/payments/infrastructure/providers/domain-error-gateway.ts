import {
	PaymentGatewayError,
	type CheckoutRequest,
	type CheckoutSession,
	type GatewayCallback,
	type GatewayCallbackEnvelope,
	type GatewayPaymentUpdate,
	type PaymentGatewayPort,
	type RefundOutcome,
} from "@kit/payment-gateway";
import type { WebhookSignatureVerifier } from "@kit/signature";

import { PaymentProviderError } from "../../domain/errors/payments.errors";

/** A gateway adapter that also hands out its callback verifier (every adapter in `@kit/payment-gateway` does). */
export type VerifyingPaymentGateway = PaymentGatewayPort & { readonly callbackVerifier: WebhookSignatureVerifier };

/** Runs a gateway call; the package's error comes out as the platform's domain error (a 400 naming the gateway). */
async function translated<T>(call: () => Promise<T>): Promise<T> {
	try {
		return await call();
	} catch (error: unknown) {
		if (error instanceof PaymentGatewayError) {
			throw new PaymentProviderError(error.gateway, error.reason);
		}
		throw error;
	}
}

/**
 * A `@kit/payment-gateway` adapter, its refusals translated into the platform's `PaymentProviderError` (ADR 020): the
 * package is framework-free and throws its own error; the app's HTTP layer answers domain errors.
 */
export class DomainErrorPaymentGateway implements VerifyingPaymentGateway {
	public readonly name: PaymentGatewayPort["name"];
	public readonly callbackVerifier: WebhookSignatureVerifier;

	public constructor(private readonly gateway: VerifyingPaymentGateway) {
		this.name = gateway.name;
		this.callbackVerifier = gateway.callbackVerifier;
	}

	public createCheckout(request: CheckoutRequest): Promise<CheckoutSession> {
		return translated(() => this.gateway.createCheckout(request));
	}

	public fetchStatus(providerPaymentId: string): Promise<GatewayPaymentUpdate> {
		return translated(() => this.gateway.fetchStatus(providerPaymentId));
	}

	public refund(providerPaymentId: string, amountMinor: number): Promise<RefundOutcome> {
		return translated(() => this.gateway.refund(providerPaymentId, amountMinor));
	}

	/** Reading a callback can call the gateway (a HitPay charge event reads its payment request), so it is translated too. */
	public readCallback(callback: GatewayCallback): Promise<GatewayPaymentUpdate | null> {
		return translated(() => this.gateway.readCallback(callback));
	}

	public verifyCallback(callback: GatewayCallback): boolean {
		return this.gateway.verifyCallback(callback);
	}

	public concernsPayment(callback: GatewayCallback): boolean {
		return this.gateway.concernsPayment(callback);
	}

	public callbackEnvelope(callback: GatewayCallback): GatewayCallbackEnvelope {
		return this.gateway.callbackEnvelope(callback);
	}
}
