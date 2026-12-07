import type {
	DeliveryClaimRequest as KitDeliveryClaimRequest,
	ReceivedWebhookFacts as KitReceivedWebhookFacts,
	ReceivedWebhookStorePort as KitReceivedWebhookStorePort,
	RefusedWebhookRecord as KitRefusedWebhookRecord,
} from "@kit/webhook";
import type { ReceivedWebhookProvider } from "@workspace/shared";

// The received-webhook log's port is @kit/webhook's (ADR 081); here it is bound to this product's providers. Every
// statement runs under the `webhooks.inbound.record` system operation.
export type { CompletedWebhookOutcome, DeliveryClaim, DeliveryCompletion } from "@kit/webhook";

export type ReceivedWebhookFacts = KitReceivedWebhookFacts<ReceivedWebhookProvider>;
export type RefusedWebhookRecord = KitRefusedWebhookRecord<ReceivedWebhookProvider>;
export type DeliveryClaimRequest = KitDeliveryClaimRequest<ReceivedWebhookProvider>;
export type ReceivedWebhookStorePort = KitReceivedWebhookStorePort<ReceivedWebhookProvider>;
