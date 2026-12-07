import {
	MAX_WEBHOOK_ENDPOINTS_PER_TENANT,
	WEBHOOK_DELIVERIES_PAGE_SIZE,
	WEBHOOK_SECRET_PATTERN,
	WebhookDeliveryFieldsSchema,
	WebhookDeliveryStatusSchema,
	WebhookEndpointDescriptionSchema,
	WebhookEndpointFieldsSchema,
	WebhookEndpointStatusSchema,
	WebhookEndpointUrlSchema,
} from "@kit/webhook/contracts";
import { z } from "zod";

import { BaseResponseSchema } from "../../../schemas/api/common";
import { defineListQuery, listFilter } from "@kit/core/contracts";
import { WebhookEventTypeSchema, WebhookSubscribableEventTypeSchema } from "./outbound-webhook-events";

/**
 * Outgoing webhooks — the merchant console's contract (ADR 082): a tenant's endpoints, their signing
 * secrets (shown once), and the delivery log. Routes live under `/tenants/:tenantSlug/webhooks`. The statuses,
 * budgets, secret rules and row fields are `@kit/webhook`'s; this product's event catalogue narrows them.
 */

export {
	DEFAULT_WEBHOOK_SECRET_GRACE_HOURS,
	MAX_WEBHOOK_ENDPOINTS_PER_TENANT,
	MAX_WEBHOOK_SECRET_GRACE_HOURS,
	RotateWebhookSecretSchema,
	WEBHOOK_DELIVERIES_PAGE_SIZE,
	WEBHOOK_DELIVERY_ERROR_MAX_LENGTH,
	WEBHOOK_ENDPOINT_DESCRIPTION_MAX_LENGTH,
	WEBHOOK_ENDPOINT_URL_MAX_LENGTH,
	WEBHOOK_SECRET_HINT_LENGTH,
	WEBHOOK_SECRET_PREFIX,
	WebhookDeliveryIdParamsSchema,
	WebhookDeliveryStatusSchema,
	WebhookEndpointDisabledReasonSchema,
	WebhookEndpointIdParamsSchema,
	WebhookEndpointStatusSchema,
	WebhookEndpointUrlSchema,
	type RotateWebhookSecret,
	type RotateWebhookSecretInput,
	type WebhookDeliveryIdParams,
	type WebhookDeliveryStatus,
	type WebhookEndpointDisabledReason,
	type WebhookEndpointIdParams,
	type WebhookEndpointStatus,
} from "@kit/webhook/contracts";

// ── Endpoint inputs ─────────────────────────────────────────────────────────

/** The types an endpoint receives: at least one, each once. */
export const WebhookEndpointEventTypesSchema = z
	.array(WebhookSubscribableEventTypeSchema)
	.min(1, { error: "Choose at least one event" })
	.max(WebhookSubscribableEventTypeSchema.options.length)
	.refine((types) => new Set(types).size === types.length, { error: "Each event can be chosen once" });

/** `POST /tenants/:tenantSlug/webhooks/endpoints`. */
export const CreateWebhookEndpointSchema = z
	.object({
		url: WebhookEndpointUrlSchema,
		description: WebhookEndpointDescriptionSchema.default(""),
		eventTypes: WebhookEndpointEventTypesSchema,
	})
	.strict();
export type CreateWebhookEndpointInput = z.input<typeof CreateWebhookEndpointSchema>;
export type CreateWebhookEndpoint = z.output<typeof CreateWebhookEndpointSchema>;

/** `PATCH /tenants/:tenantSlug/webhooks/endpoints/:endpointId`: at least one field. */
export const UpdateWebhookEndpointSchema = z
	.object({
		url: WebhookEndpointUrlSchema.optional(),
		description: WebhookEndpointDescriptionSchema.optional(),
		eventTypes: WebhookEndpointEventTypesSchema.optional(),
	})
	.strict()
	.refine((input) => input.url !== undefined || input.description !== undefined || input.eventTypes !== undefined, { error: "Change at least one field" });
export type UpdateWebhookEndpointInput = z.input<typeof UpdateWebhookEndpointSchema>;
export type UpdateWebhookEndpoint = z.output<typeof UpdateWebhookEndpointSchema>;

// ── Endpoint responses ──────────────────────────────────────────────────────

/** An endpoint as its tenant sees it. The secret itself is never returned after create / rotate. */
export const WebhookEndpointSummarySchema = BaseResponseSchema.extend({
	...WebhookEndpointFieldsSchema.shape,
	eventTypes: z.array(WebhookSubscribableEventTypeSchema),
});
export type WebhookEndpointSummary = z.output<typeof WebhookEndpointSummarySchema>;

/** Create and rotate answer with the endpoint and its new secret, shown this once. */
export const WebhookEndpointWithSecretSchema = z.object({
	endpoint: WebhookEndpointSummarySchema,
	secret: z.string().regex(WEBHOOK_SECRET_PATTERN),
});
export type WebhookEndpointWithSecret = z.output<typeof WebhookEndpointWithSecretSchema>;

/** `GET …/webhooks/endpoints` — a tenant has at most {@link MAX_WEBHOOK_ENDPOINTS_PER_TENANT}, so one page holds them all. */
export const webhookEndpointListQuery = defineListQuery({
	sortable: ["createdAt"],
	defaultSort: [{ field: "createdAt", direction: "desc" }],
	filter: {
		status: listFilter.enumeration(WebhookEndpointStatusSchema, { eq: true }),
	},
	params: {},
	defaultLimit: MAX_WEBHOOK_ENDPOINTS_PER_TENANT,
});
export const WebhookEndpointListQuerySchema = webhookEndpointListQuery.schema;
export type WebhookEndpointListQuery = z.output<typeof WebhookEndpointListQuerySchema>;
export type WebhookEndpointListSortField = (typeof webhookEndpointListQuery.sortable)[number];

// ── Deliveries ──────────────────────────────────────────────────────────────

/** One delivery of one event to one endpoint, as the delivery log shows it. */
export const WebhookDeliverySummarySchema = WebhookDeliveryFieldsSchema.extend({ eventType: WebhookEventTypeSchema });
export type WebhookDeliverySummary = z.output<typeof WebhookDeliverySummarySchema>;

/** `GET …/webhooks/deliveries` — newest first, filterable by status, event type and endpoint. */
export const webhookDeliveryListQuery = defineListQuery({
	sortable: ["createdAt"],
	defaultSort: [{ field: "createdAt", direction: "desc" }],
	filter: {
		status: listFilter.enumeration(WebhookDeliveryStatusSchema, { eq: true, in: true }),
		eventType: listFilter.enumeration(WebhookEventTypeSchema, { eq: true, in: true }),
		endpointId: listFilter.uuid({ eq: true }),
	},
	params: {},
	defaultLimit: WEBHOOK_DELIVERIES_PAGE_SIZE,
});
export const WebhookDeliveryListQuerySchema = webhookDeliveryListQuery.schema;
export type WebhookDeliveryListQuery = z.output<typeof WebhookDeliveryListQuerySchema>;
export type WebhookDeliveryListSortField = (typeof webhookDeliveryListQuery.sortable)[number];
