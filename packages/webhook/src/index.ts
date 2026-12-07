// Webhooks in both directions. Inbound: the one path every received webhook takes (verify, claim the delivery once,
// hand it to its owner, record the outcome), the provider-profile helpers and the kept-header allowlist. Outbound:
// the endpoint aggregate, the signed delivery pipeline with retries, back-off and auto-disable, and the ports the
// product implements over its database. Which events and providers exist, who may manage endpoints, the routes and
// the notices stay in the product.
export { DERIVED_DELIVERY_ID_SEPARATOR, deliveryIdOf, eventTypeOf, type InboundWebhookEnvelope, type InboundWebhookProfile } from "./inbound/inbound-webhook-profile";
export {
	deliveryInProgress,
	InboundWebhookReceiver,
	RECEIVED_WEBHOOK_CLAIM_LEASE_MS,
	type InboundWebhookLog,
	type InboundWebhookReceiverDeps,
	type OutcomeNotLoggedLine,
	type RefusalNotLoggedLine,
} from "./inbound/inbound-webhook-receiver";
export type { InboundWebhookHandling, InboundWebhookReceiverPort, ReceiveWebhookInput, WebhookReception } from "./inbound/inbound-webhook-receiver.port";
export { keptHeaders, STANDARD_KEPT_WEBHOOK_HEADERS } from "./inbound/kept-headers";
export type {
	CompletedWebhookOutcome,
	DeliveryClaim,
	DeliveryClaimRequest,
	DeliveryCompletion,
	ReceivedWebhookFacts,
	ReceivedWebhookStorePort,
	RefusedWebhookRecord,
} from "./inbound/received-webhook-store.port";
export type { WebhookFailure, WebhookFailureReaderPort } from "./inbound/webhook-failure-reader.port";
export { deliveryRetryDelayMs, nextDeliveryState, WEBHOOK_DELIVERY_RETRY_POLICY, type DeliveryRetryPolicy, type DeliveryTransition } from "./outbound/delivery-retry.policy";
export {
	WEBHOOK_DELIVERY_LEASE_MS,
	WEBHOOK_EVENT_RETENTION_MS,
	WEBHOOK_FAN_OUT_GRACE_MS,
	WEBHOOK_SEND_CONCURRENCY,
	WEBHOOK_SWEEP_BATCH,
	WebhookDeliveryEngine,
	type DeliverFailedLine,
	type DeliveryRun,
	type EndpointAutoDisabledLine,
	type EndpointHealthConflictLine,
	type SweepResult,
	type WebhookDeliveryCatalogue,
	type WebhookDeliveryEngineDeps,
	type WebhookDeliveryLog,
	type WebhookDeliveryOperations,
} from "./outbound/webhook-delivery-engine";
export {
	WEBHOOK_ENDPOINT_AUTO_DISABLE_THRESHOLD,
	WebhookEndpoint,
	type NewWebhookEndpoint,
	type SealedWebhookSecret,
	type WebhookEndpointDetails,
	type WebhookEndpointState,
	type WebhookEventCatalogue,
} from "./outbound/webhook-endpoint.aggregate";
export type { NewWebhookSecret, WebhookSecretsPort } from "./outbound/webhook-secrets.port";
export type { WebhookSendOutcome, WebhookSendRequest, WebhookSenderPort } from "./outbound/webhook-sender.port";
export { signingTimestamp, WEBHOOK_USER_AGENT, webhookDeliveryHeaders, webhookSignatureHeader } from "./outbound/webhook-signature";
export { WebhookDeliveryQueued, WebhookEndpointAutoDisabled, WebhookEventRecorded, type WebhookEndpointEvent } from "./outbound/webhook.events";
export {
	WebhookDeliveryInProgressError,
	WebhookDeliveryNotFoundError,
	WebhookEndpointChangedError,
	WebhookEndpointLimitReachedError,
	WebhookEndpointNotActiveError,
	WebhookEndpointNotFoundError,
	WebhookEndpointUrlRefusedError,
	WebhooksNotConfiguredError,
	type WebhookErrorCode,
} from "./outbound/webhooks.errors";
export type {
	DeliveryAttemptRecord,
	NewWebhookDelivery,
	NewWebhookEvent,
	StoredWebhookDelivery,
	StoredWebhookEvent,
	WebhookDeliveryRepository,
	WebhookDeliveryScope,
	WebhookEndpointRepository,
	WebhookEventStore,
} from "./outbound/webhooks.repositories";
export {
	receivedWebhookSeedRow,
	webhookDeliverySeedRow,
	type ReceivedWebhookSeed,
	type ReceivedWebhookSeedRow,
	type WebhookDeliverySeed,
	type WebhookDeliverySeedRow,
} from "./seed";
export {
	RECEIVED_WEBHOOK_POLICIES,
	WEBHOOK_DELIVERY_POLICIES,
	WEBHOOK_ENDPOINT_POLICIES,
	WEBHOOK_EVENT_POLICIES,
	WEBHOOK_PERMISSION_ACTIONS,
	WEBHOOK_PERMISSION_RESOURCE,
	type ReceivedWebhookPolicy,
	type WebhookDeliveryPolicy,
	type WebhookEndpointPolicy,
	type WebhookEventPolicy,
	type WebhookPermissionAction,
} from "./security";
