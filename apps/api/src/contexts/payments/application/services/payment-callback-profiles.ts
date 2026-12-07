import { billplzCallbackEnvelope } from "@kit/billplz";
import { chipCallbackEnvelope } from "@kit/chip";
import { hitpayCallbackEnvelope } from "@kit/hitpay";
import type { GatewayCallback, GatewayCallbackEnvelope } from "@kit/payment-gateway";
import { fakeCallbackEnvelope } from "@kit/payment-gateway/testing";
import type { PaymentProviderName, ReceivedWebhookProvider } from "@workspace/shared";

import { deliveryIdOf, eventTypeOf, type InboundWebhookEnvelope, type InboundWebhookProfile } from "../../../webhooks/inbound/public-api";

// How each gateway's callbacks are told apart (ADR 081 §Delivery ids). The identity itself is the gateway's, read by
// its kit (`@kit/billplz`, `@kit/chip`, `@kit/hitpay`, the fake in `@kit/payment-gateway/testing`) from signed fields only; the inbound path's own limits (a delivery id or event name too long
// to store reads as none) are applied here, exactly as for every other provider.

/** A gateway's envelope reader as an inbound webhook profile under `provider`. */
export function gatewayCallbackProfile(provider: ReceivedWebhookProvider, envelopeOf: (callback: GatewayCallback) => GatewayCallbackEnvelope): InboundWebhookProfile {
	return {
		provider,
		envelopeOf: (request: GatewayCallback): InboundWebhookEnvelope => {
			const { deliveryId, eventType } = envelopeOf(request);
			return { deliveryId: deliveryIdOf([deliveryId ?? undefined]), eventType: eventTypeOf(eventType ?? undefined) };
		},
	};
}

/** Each payment gateway's callback profile, under the received-webhooks provider it is recorded as. */
export const PAYMENT_CALLBACK_PROFILES: Readonly<Record<PaymentProviderName, InboundWebhookProfile>> = {
	BILLPLZ: gatewayCallbackProfile("BILLPLZ", billplzCallbackEnvelope),
	CHIP: gatewayCallbackProfile("CHIP", chipCallbackEnvelope),
	HITPAY: gatewayCallbackProfile("HITPAY", hitpayCallbackEnvelope),
	FAKE: gatewayCallbackProfile("FAKE_PAYMENTS", fakeCallbackEnvelope),
};
