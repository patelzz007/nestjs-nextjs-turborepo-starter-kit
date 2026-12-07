/*
 * The inbound half of the webhooks context's public surface (ADR 081). Receiving contexts import only
 * this file (or the context's own public-api.ts, which re-exports it).
 *
 * - `WebhooksInboundModule`: import it for `INBOUND_WEBHOOK_RECEIVER` (`InboundWebhookReceiverPort`),
 *   the one path every inbound webhook takes — verify → claim → hand to your handler → record.
 * - The provider profiles (how each provider's deliveries are told apart).
 *
 * The signature schemes (one keyed verifier per scheme, keyed by the receiving context with its own secret) and
 * `inboundWebhookRequest` (a route's raw body and headers as the receiver takes them) are the public package
 * `@kit/signature`: import them from there.
 */
export type { InboundWebhookHandling, InboundWebhookReceiverPort, ReceiveWebhookInput, WebhookReception } from "./application/ports/inbound-webhook-receiver.port";
export { INBOUND_WEBHOOK_RECEIVER } from "./application/ports/webhooks-inbound.tokens";
export { deliveryIdOf, eventTypeOf, type InboundWebhookEnvelope, type InboundWebhookProfile } from "./domain/deliveries/inbound-webhook-profile";
export {
	GITHUB_WEBHOOK_PROFILE,
	NOTION_WEBHOOK_PROFILE,
	RESEND_WEBHOOK_PROFILE,
	TWILIO_INBOUND_MESSAGE_PROFILE,
	TWILIO_STATUS_CALLBACK_PROFILE,
} from "./domain/deliveries/provider-profiles";

// ── The Nest module (last: the values above must be initialised before its graph loads) ──
export { WebhooksInboundModule } from "./webhooks-inbound.module";
