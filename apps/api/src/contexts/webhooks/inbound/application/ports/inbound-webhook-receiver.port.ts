import type { InboundWebhookReceiverPort as KitInboundWebhookReceiverPort, ReceiveWebhookInput as KitReceiveWebhookInput } from "@kit/webhook";
import type { ReceivedWebhookProvider } from "@workspace/shared";

// The one path every inbound webhook takes is @kit/webhook's (ADR 081): verify → claim → hand over → record.
// Here it is bound to this product's providers.
export type { InboundWebhookHandling, WebhookReception } from "@kit/webhook";

/** One received request, and what its route does with each turn of it. */
export type ReceiveWebhookInput<TResult> = KitReceiveWebhookInput<TResult, ReceivedWebhookProvider>;

export type InboundWebhookReceiverPort = KitInboundWebhookReceiverPort<ReceivedWebhookProvider>;
