import { EpochMsSchema } from "@kit/core/contracts";
import { z } from "zod";

/**
 * Outgoing webhooks: what an integrator's endpoint, its signing secret and its delivery log look like, whatever
 * events the product sends. The product's event catalogue narrows `eventTypes` / `eventType` (its schemas extend
 * these, keeping every field's place).
 */

// ── Budgets (mirror the column sizes of the model fragment) ─────────────────

/** Longest endpoint URL (`WebhookEndpoint.url`). */
export const WEBHOOK_ENDPOINT_URL_MAX_LENGTH = 2048;
/** Longest endpoint description (`WebhookEndpoint.description`). */
export const WEBHOOK_ENDPOINT_DESCRIPTION_MAX_LENGTH = 200;
/** Most live endpoints one tenant may have (each event is sent to every subscribed one). */
export const MAX_WEBHOOK_ENDPOINTS_PER_TENANT = 10;
/** Longest error kept on a delivery (`WebhookDelivery.lastError`); a longer one is cut. */
export const WEBHOOK_DELIVERY_ERROR_MAX_LENGTH = 500;
/** Every signing secret starts with this, so a leaked one is recognisable in a scan. */
export const WEBHOOK_SECRET_PREFIX = "whsec_";

/** A signing secret: the `whsec_` prefix (a pattern, not `startsWith`, so the JSON Schema stays a plain `pattern` the API's validator knows). */
export const WEBHOOK_SECRET_PATTERN = /^whsec_/;
/** Characters of the secret's end shown in the console to tell secrets apart. */
export const WEBHOOK_SECRET_HINT_LENGTH = 4;
/** How long the previous secret still signs after a rotation, unless asked otherwise. */
export const DEFAULT_WEBHOOK_SECRET_GRACE_HOURS = 24;
/** The longest grace a rotation may keep the previous secret for. */
export const MAX_WEBHOOK_SECRET_GRACE_HOURS = 72;
/** Delivery-log page size. */
export const WEBHOOK_DELIVERIES_PAGE_SIZE = 25;

// ── Signature headers (documented for receivers) ─────────────────────────────

/** `t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<raw body>">` (a second `v1=` during a secret rotation's grace). */
export const WEBHOOK_SIGNATURE_HEADER = "Webhook-Signature";
/** The delivery id: the same on every retry of one delivery, so a receiver can drop a repeat. */
export const WEBHOOK_ID_HEADER = "Webhook-Id";
/** The signing time in unix seconds (the same value as the signature's `t=`). */
export const WEBHOOK_TIMESTAMP_HEADER = "Webhook-Timestamp";
/** How far a receiver should accept a signature's time from its own clock. */
export const WEBHOOK_SIGNATURE_TOLERANCE_SECONDS = 300;

// ── Enums (mirror the model fragment's enums) ───────────────────────────────

/** Mirrors the Prisma enum `WebhookEndpointStatus`. */
export const WebhookEndpointStatusSchema = z.enum(["ACTIVE", "DISABLED"]);
export type WebhookEndpointStatus = z.output<typeof WebhookEndpointStatusSchema>;

/**
 * Why an endpoint is disabled. Mirrors the Prisma enum `WebhookEndpointDisabledReason`.
 * - `MANUAL` — a member turned it off.
 * - `FAILING` — the platform turned it off after too many deliveries in a row gave up.
 */
export const WebhookEndpointDisabledReasonSchema = z.enum(["MANUAL", "FAILING"]);
export type WebhookEndpointDisabledReason = z.output<typeof WebhookEndpointDisabledReasonSchema>;

/**
 * Where a delivery is. Mirrors the Prisma enum `WebhookDeliveryStatus`.
 * - `PENDING` — waiting for its first attempt (or for a redelivery).
 * - `FAILED` — an attempt failed; another is scheduled at `nextAttemptAt`.
 * - `SUCCEEDED` — the endpoint answered 2xx.
 * - `DEAD` — every attempt failed; no more are made (a member can redeliver it).
 * - `CANCELLED` — the endpoint was disabled or removed before it could be delivered.
 */
export const WebhookDeliveryStatusSchema = z.enum(["PENDING", "FAILED", "SUCCEEDED", "DEAD", "CANCELLED"]);
export type WebhookDeliveryStatus = z.output<typeof WebhookDeliveryStatusSchema>;

// ── Endpoint inputs ─────────────────────────────────────────────────────────

/** An endpoint's address. Only the shape is checked here; the API also requires HTTPS and a public host. */
export const WebhookEndpointUrlSchema = z.url({ protocol: /^https?$/, error: "Enter an http(s) address" }).max(WEBHOOK_ENDPOINT_URL_MAX_LENGTH);

/** An endpoint's description, trimmed. */
export const WebhookEndpointDescriptionSchema = z.string().trim().max(WEBHOOK_ENDPOINT_DESCRIPTION_MAX_LENGTH);

/** How long the previous secret keeps signing after a rotation (0 = stop now, e.g. after a leak). */
export const RotateWebhookSecretSchema = z
	.object({
		keepPreviousForHours: z.number().int().min(0).max(MAX_WEBHOOK_SECRET_GRACE_HOURS).default(DEFAULT_WEBHOOK_SECRET_GRACE_HOURS),
	})
	.strict();
export type RotateWebhookSecretInput = z.input<typeof RotateWebhookSecretSchema>;
export type RotateWebhookSecret = z.output<typeof RotateWebhookSecretSchema>;

export const WebhookEndpointIdParamsSchema = z.object({ endpointId: z.uuid() }).strict();
export type WebhookEndpointIdParams = z.output<typeof WebhookEndpointIdParamsSchema>;

export const WebhookDeliveryIdParamsSchema = z.object({ deliveryId: z.uuid() }).strict();
export type WebhookDeliveryIdParams = z.output<typeof WebhookDeliveryIdParamsSchema>;

// ── Rows, before the catalogue narrows them ─────────────────────────────────

/** An endpoint's own fields as its tenant sees them (the product adds the base response fields and narrows `eventTypes`). The secret itself is never returned after create / rotate. */
export const WebhookEndpointFieldsSchema = z.object({
	id: z.uuid(),
	url: z.string().min(1).max(WEBHOOK_ENDPOINT_URL_MAX_LENGTH),
	description: z.string().max(WEBHOOK_ENDPOINT_DESCRIPTION_MAX_LENGTH),
	eventTypes: z.array(z.string()),
	status: WebhookEndpointStatusSchema,
	disabledReason: WebhookEndpointDisabledReasonSchema.nullable(),
	disabledAt: EpochMsSchema.nullable(),
	/** The current secret's last characters ("…a1b2"), to tell secrets apart. */
	secretHint: z.string().length(WEBHOOK_SECRET_HINT_LENGTH),
	/** While set (and in the future), deliveries are also signed with the previous secret. */
	previousSecretExpiresAt: EpochMsSchema.nullable(),
	/** Deliveries in a row that gave up (reset by any success); at the threshold the endpoint turns itself off. */
	consecutiveFailures: z.number().int().nonnegative(),
	lastDeliveryAt: EpochMsSchema.nullable(),
	/** Optimistic-concurrency version: every change increments it. */
	version: z.number().int().nonnegative(),
});

/** One delivery of one event to one endpoint, as the delivery log shows it (the product narrows `eventType`). */
export const WebhookDeliveryFieldsSchema = z.object({
	/** Sent as `Webhook-Id`: stable across retries and redeliveries. */
	id: z.uuid(),
	endpointId: z.uuid(),
	endpointUrl: z.string().min(1).max(WEBHOOK_ENDPOINT_URL_MAX_LENGTH),
	eventId: z.uuid(),
	eventType: z.string(),
	status: WebhookDeliveryStatusSchema,
	attempts: z.number().int().nonnegative(),
	nextAttemptAt: EpochMsSchema.nullable(),
	lastAttemptAt: EpochMsSchema.nullable(),
	/** The endpoint's HTTP status on the last attempt; null when it never answered (timeout, refused, blocked). */
	lastStatusCode: z.number().int().nullable(),
	lastError: z.string().max(WEBHOOK_DELIVERY_ERROR_MAX_LENGTH).nullable(),
	lastDurationMs: z.number().int().nonnegative().nullable(),
	deliveredAt: EpochMsSchema.nullable(),
	createdAt: EpochMsSchema,
});
