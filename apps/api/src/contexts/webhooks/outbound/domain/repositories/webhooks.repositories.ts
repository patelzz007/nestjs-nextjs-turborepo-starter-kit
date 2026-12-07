import type {
	NewWebhookDelivery as KitNewWebhookDelivery,
	NewWebhookEvent as KitNewWebhookEvent,
	WebhookDeliveryRepository as KitWebhookDeliveryRepository,
	WebhookEndpointRepository as KitWebhookEndpointRepository,
	WebhookEventStore as KitWebhookEventStore,
} from "@kit/webhook";
import type { WebhookEventDraft, WebhookEventType, WebhookSubscribableEventType } from "@workspace/shared";

// The repository ports are @kit/webhook's (ADR 082); here they are bound to this product's event catalogue.
export type { DeliveryAttemptRecord, StoredWebhookDelivery, StoredWebhookEvent } from "@kit/webhook";

export type WebhookEndpointRepository = KitWebhookEndpointRepository<WebhookSubscribableEventType, WebhookEventType>;
export type NewWebhookEvent = KitNewWebhookEvent<WebhookEventDraft>;
export type WebhookEventStore = KitWebhookEventStore<WebhookEventDraft>;
export type NewWebhookDelivery = KitNewWebhookDelivery<WebhookEventType>;
export type WebhookDeliveryRepository = KitWebhookDeliveryRepository<WebhookEventType>;
