// What this package's tables need from the product's row-level security declarations and permission catalogue
// (packages plan R5, R6). The product lists these under each table; its declaration types check every name against
// its schema, its rule vocabulary and its catalogue, so adding the package cannot forget its security.

/** The permission resource the outgoing-webhook tables check: the product's catalogue must hold it with these actions. */
export const WEBHOOK_PERMISSION_RESOURCE = "WEBHOOK";

/** The actions a member needs: READ to see endpoints and deliveries, CREATE / UPDATE / DELETE to manage them. */
export type WebhookPermissionAction = "READ" | "CREATE" | "UPDATE" | "DELETE";

export const WEBHOOK_PERMISSION_ACTIONS: readonly WebhookPermissionAction[] = ["READ", "CREATE", "UPDATE", "DELETE"];

/** A system-operation-only policy. */
interface SystemPolicy<TName extends string> {
	readonly name: TName;
	readonly rule: "system";
}

/** A permission-checked policy on the row's `tenantId`. */
interface WebhookPermissionPolicy<TName extends string> {
	readonly name: TName;
	readonly rule: "permissionRead" | "permissionInsert" | "permissionUpdate";
	readonly resource: "WEBHOOK";
	readonly action: WebhookPermissionAction;
	readonly column: "tenantId";
}

/**
 * Any session may append an event that is not fanned out yet, like an outbox. The product's generator implements the
 * one-off rule `webhookEventAppend` on `WebhookEvent` as `INSERT WITH CHECK ("fannedOutAt" IS NULL)`.
 */
interface WebhookEventAppendPolicy {
	readonly name: "webhook_event_append";
	readonly rule: "webhookEventAppend";
}

export type WebhookEndpointPolicy = SystemPolicy<"webhook_endpoint_system"> | WebhookPermissionPolicy<string>;
export type WebhookDeliveryPolicy = SystemPolicy<"webhook_delivery_system"> | WebhookPermissionPolicy<string>;
export type WebhookEventPolicy = SystemPolicy<"webhook_event_bypass"> | WebhookEventAppendPolicy;
export type ReceivedWebhookPolicy = SystemPolicy<"received_webhook_bypass">;

/** `WebhookEndpoint`: managed by members holding the webhook permissions, inside their tenant; the delivery worker as a system operation. */
export const WEBHOOK_ENDPOINT_POLICIES: readonly WebhookEndpointPolicy[] = [
	{ name: "webhook_endpoint_system", rule: "system" },
	{ name: "webhook_endpoint_read", rule: "permissionRead", resource: "WEBHOOK", action: "READ", column: "tenantId" },
	{ name: "webhook_endpoint_manage_read", rule: "permissionRead", resource: "WEBHOOK", action: "UPDATE", column: "tenantId" },
	{ name: "webhook_endpoint_creator_read", rule: "permissionRead", resource: "WEBHOOK", action: "CREATE", column: "tenantId" },
	{ name: "webhook_endpoint_remover_read", rule: "permissionRead", resource: "WEBHOOK", action: "DELETE", column: "tenantId" },
	{ name: "webhook_endpoint_insert", rule: "permissionInsert", resource: "WEBHOOK", action: "CREATE", column: "tenantId" },
	{ name: "webhook_endpoint_update", rule: "permissionUpdate", resource: "WEBHOOK", action: "UPDATE", column: "tenantId" },
	{ name: "webhook_endpoint_remove", rule: "permissionUpdate", resource: "WEBHOOK", action: "DELETE", column: "tenantId" },
];

/** `WebhookDelivery`: read by members who may see webhooks, queued again (a test, a redelivery) by those who may manage them. */
export const WEBHOOK_DELIVERY_POLICIES: readonly WebhookDeliveryPolicy[] = [
	{ name: "webhook_delivery_system", rule: "system" },
	{ name: "webhook_delivery_read", rule: "permissionRead", resource: "WEBHOOK", action: "READ", column: "tenantId" },
	{ name: "webhook_delivery_manage_read", rule: "permissionRead", resource: "WEBHOOK", action: "UPDATE", column: "tenantId" },
	{ name: "webhook_delivery_insert", rule: "permissionInsert", resource: "WEBHOOK", action: "UPDATE", column: "tenantId" },
	{ name: "webhook_delivery_update", rule: "permissionUpdate", resource: "WEBHOOK", action: "UPDATE", column: "tenantId" },
];

/** `WebhookEvent`: appended by any producer's transaction, everything else a system operation. */
export const WEBHOOK_EVENT_POLICIES: readonly WebhookEventPolicy[] = [
	{ name: "webhook_event_bypass", rule: "system" },
	{ name: "webhook_event_append", rule: "webhookEventAppend" },
];

/** `ReceivedWebhook`: written and read only as system operations (the receiver, the admin viewer). */
export const RECEIVED_WEBHOOK_POLICIES: readonly ReceivedWebhookPolicy[] = [{ name: "received_webhook_bypass", rule: "system" }];
