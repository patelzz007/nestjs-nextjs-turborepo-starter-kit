import type { InboundWebhookProfile as KitInboundWebhookProfile } from "@kit/webhook";
import type { ReceivedWebhookProvider } from "@workspace/shared";

// How a verified request names its delivery is @kit/webhook's (ADR 081 §Delivery ids); this product's providers
// are its own. GitHub and Resend send their own delivery id; Billplz, CHIP, the fake gateway and Twilio send none,
// so one is derived from their signed fields.
export { DERIVED_DELIVERY_ID_SEPARATOR, deliveryIdOf, eventTypeOf, type InboundWebhookEnvelope } from "@kit/webhook";

/** How one of this product's providers' deliveries are told apart. */
export type InboundWebhookProfile = KitInboundWebhookProfile<ReceivedWebhookProvider>;
