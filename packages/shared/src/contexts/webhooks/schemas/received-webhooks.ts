import { ReceivedWebhookDetailFieldsSchema, ReceivedWebhookFieldsSchema, ReceivedWebhookOutcomeSchema, ReceivedWebhookVerificationSchema } from "@kit/webhook/contracts";
import { z } from "zod";

import { defineListQuery, listFilter, ListSearchSchema } from "@kit/core/contracts";

/**
 * Received webhooks — the admin viewer's contract (`GET /admin/webhooks/received`,
 * `GET /admin/webhooks/received/:id`, ADR 081). One row per request a provider
 * (GitHub, Resend, Billplz, CHIP, the fake gateway, Twilio) sent this server,
 * verified or not, with what its signature check said and what it came to. The
 * rows, enums and budgets are `@kit/webhook`'s; this product names its providers.
 */

export {
	RECEIVED_WEBHOOK_DELIVERY_ID_MAX_LENGTH,
	RECEIVED_WEBHOOK_ERROR_SUMMARY_MAX_LENGTH,
	RECEIVED_WEBHOOK_EVENT_TYPE_MAX_LENGTH,
	RECEIVED_WEBHOOK_HEADER_VALUE_MAX_LENGTH,
	ReceivedWebhookHeadersSchema,
	ReceivedWebhookIdParamSchema,
	ReceivedWebhookOutcomeSchema,
	ReceivedWebhookVerificationSchema,
	type ReceivedWebhookHeaders,
	type ReceivedWebhookIdParam,
	type ReceivedWebhookOutcome,
	type ReceivedWebhookVerification,
} from "@kit/webhook/contracts";

/** Who sent it. Mirrors the Prisma enum `ReceivedWebhookProvider`. */
export const ReceivedWebhookProviderSchema = z.enum(["GITHUB", "RESEND", "BILLPLZ", "CHIP", "HITPAY", "FAKE_PAYMENTS", "TWILIO", "NOTION"]);
export type ReceivedWebhookProvider = z.output<typeof ReceivedWebhookProviderSchema>;

/** One received webhook in the list. */
export const ReceivedWebhookSummarySchema = ReceivedWebhookFieldsSchema.extend({ provider: ReceivedWebhookProviderSchema });
export type ReceivedWebhookSummary = z.output<typeof ReceivedWebhookSummarySchema>;

/** One received webhook, complete. */
export const ReceivedWebhookDetailSchema = ReceivedWebhookSummarySchema.extend(ReceivedWebhookDetailFieldsSchema.shape);
export type ReceivedWebhookDetail = z.output<typeof ReceivedWebhookDetailSchema>;

/** `GET /admin/webhooks/received` (newest first) — see docs/technical/api/list-queries.md. `search` matches the delivery id, event and correlation id. */
export const receivedWebhookListQuery = defineListQuery({
	sortable: ["receivedAt"],
	defaultSort: [{ field: "receivedAt", direction: "desc" }],
	filter: {
		provider: listFilter.enumeration(ReceivedWebhookProviderSchema, { eq: true, in: true }),
		outcome: listFilter.enumeration(ReceivedWebhookOutcomeSchema, { eq: true, in: true }),
		verification: listFilter.enumeration(ReceivedWebhookVerificationSchema, { eq: true, in: true }),
		receivedAt: listFilter.epochMs({ gte: true, lte: true }),
	},
	params: { search: ListSearchSchema },
});
export const ReceivedWebhookListQuerySchema = receivedWebhookListQuery.schema;
export type ReceivedWebhookListQuery = z.output<typeof ReceivedWebhookListQuerySchema>;
export type ReceivedWebhookListSortField = (typeof receivedWebhookListQuery.sortable)[number];
