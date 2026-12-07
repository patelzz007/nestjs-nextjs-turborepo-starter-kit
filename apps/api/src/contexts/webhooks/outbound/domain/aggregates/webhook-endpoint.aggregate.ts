import {
	WebhookEndpoint as KitWebhookEndpoint,
	type NewWebhookEndpoint as KitNewWebhookEndpoint,
	type WebhookEndpointDetails as KitWebhookEndpointDetails,
	type WebhookEndpointState as KitWebhookEndpointState,
	type WebhookEventCatalogue,
} from "@kit/webhook";
import { WebhookEndpointEventTypesSchema, type EpochMs, type WebhookSubscribableEventType } from "@workspace/shared";

// The endpoint aggregate is @kit/webhook's (ADR 082); here it is bound to this product's public event catalogue.
export { WEBHOOK_ENDPOINT_AUTO_DISABLE_THRESHOLD, type SealedWebhookSecret } from "@kit/webhook";

/** The catalogue as the aggregate checks it: at least one subscribable type, each once; `webhook.test` reaches every endpoint. */
export const WEBHOOK_EVENT_CATALOGUE: WebhookEventCatalogue<WebhookSubscribableEventType> = {
	subscribedTypes: (types: readonly WebhookSubscribableEventType[]): readonly WebhookSubscribableEventType[] => WebhookEndpointEventTypesSchema.parse([...types]),
	testType: "webhook.test",
};

export type WebhookEndpoint = KitWebhookEndpoint<WebhookSubscribableEventType>;
export type WebhookEndpointState = KitWebhookEndpointState<WebhookSubscribableEventType>;
export type NewWebhookEndpoint = KitNewWebhookEndpoint<WebhookSubscribableEventType>;
export type WebhookEndpointDetails = KitWebhookEndpointDetails<WebhookSubscribableEventType>;

/** Registers a new endpoint against the catalogue. */
export function registerWebhookEndpoint(input: NewWebhookEndpoint, now: EpochMs): WebhookEndpoint {
	return KitWebhookEndpoint.register(input, now, WEBHOOK_EVENT_CATALOGUE);
}

/** Rebuilds an endpoint from its stored state. */
export function restoreWebhookEndpoint(state: WebhookEndpointState): WebhookEndpoint {
	return KitWebhookEndpoint.restore(state, WEBHOOK_EVENT_CATALOGUE);
}
