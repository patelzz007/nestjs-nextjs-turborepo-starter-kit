import { EpochMsSchema } from "@kit/core/contracts";
import { z } from "zod";

/**
 * Received webhooks: one row per request a provider sent this server, verified or not, with what its signature check
 * said and what it came to. No payload is kept: its SHA-256 and size, and an allowlist of non-secret headers.
 * `correlationId` joins a row to its request in the HTTP audit trail. Which providers exist is the product's: its
 * schemas narrow `provider`.
 */

// ── Enums (mirror the model fragment's enums) ───────────────────────────────

/** What the signature check said. Mirrors the Prisma enum `ReceivedWebhookVerification`. */
export const ReceivedWebhookVerificationSchema = z.enum(["VALID", "INVALID", "MISSING", "NOT_CONFIGURED"]);
export type ReceivedWebhookVerification = z.output<typeof ReceivedWebhookVerificationSchema>;

/** What it came to. Mirrors the Prisma enum `ReceivedWebhookOutcome`. */
export const ReceivedWebhookOutcomeSchema = z.enum(["PROCESSING", "RECORDED", "DUPLICATE", "IGNORED", "REJECTED", "FAILED"]);
export type ReceivedWebhookOutcome = z.output<typeof ReceivedWebhookOutcomeSchema>;

// ── Budgets (mirror the column sizes of the model fragment) ─────────────────

/** Longest delivery id kept (`ReceivedWebhook.providerDeliveryId`). */
export const RECEIVED_WEBHOOK_DELIVERY_ID_MAX_LENGTH = 255;
/** Longest event name kept (`ReceivedWebhook.eventType`). */
export const RECEIVED_WEBHOOK_EVENT_TYPE_MAX_LENGTH = 100;
/** Longest error summary kept (`ReceivedWebhook.errorSummary`). */
export const RECEIVED_WEBHOOK_ERROR_SUMMARY_MAX_LENGTH = 500;
/** Longest header value kept; a longer one is cut. */
export const RECEIVED_WEBHOOK_HEADER_VALUE_MAX_LENGTH = 512;
/** Hex SHA-256 is 64 characters. */
const SHA256_HEX_LENGTH = 64;

// ── Rows ────────────────────────────────────────────────────────────────────

/** One received webhook in the list (the product narrows `provider`). */
export const ReceivedWebhookFieldsSchema = z.object({
	id: z.uuid(),
	provider: z.string(),
	providerDeliveryId: z.string().min(1).max(RECEIVED_WEBHOOK_DELIVERY_ID_MAX_LENGTH).nullable(),
	eventType: z.string().min(1).max(RECEIVED_WEBHOOK_EVENT_TYPE_MAX_LENGTH).nullable(),
	verification: ReceivedWebhookVerificationSchema,
	outcome: ReceivedWebhookOutcomeSchema,
	/** The HTTP status answered; null while the owning module is still processing it. */
	httpStatus: z.number().int().nullable(),
	attempts: z.number().int().nonnegative(),
	duplicateCount: z.number().int().nonnegative(),
	receivedAt: EpochMsSchema,
	lastReceivedAt: EpochMsSchema,
	completedAt: EpochMsSchema.nullable(),
	correlationId: z.string().min(1).nullable(),
});

/** The allowlisted request headers kept with a delivery (no signature, authorization or cookie). */
export const ReceivedWebhookHeadersSchema = z.record(z.string().min(1), z.string().max(RECEIVED_WEBHOOK_HEADER_VALUE_MAX_LENGTH));
export type ReceivedWebhookHeaders = z.output<typeof ReceivedWebhookHeadersSchema>;

/** What a complete row adds to the list's fields. */
export const ReceivedWebhookDetailFieldsSchema = z.object({
	payloadSha256: z.string().length(SHA256_HEX_LENGTH),
	payloadBytes: z.number().int().nonnegative(),
	headers: ReceivedWebhookHeadersSchema,
	errorSummary: z.string().min(1).max(RECEIVED_WEBHOOK_ERROR_SUMMARY_MAX_LENGTH).nullable(),
	claimedAt: EpochMsSchema.nullable(),
});

/** One received webhook's id in a route. */
export const ReceivedWebhookIdParamSchema = z.object({ id: z.uuid() }).strict();
export type ReceivedWebhookIdParam = z.output<typeof ReceivedWebhookIdParamSchema>;
