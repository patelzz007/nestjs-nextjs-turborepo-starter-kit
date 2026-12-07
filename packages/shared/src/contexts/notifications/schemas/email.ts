import { z } from "zod";

import { EpochMsSchema } from "../../../schemas/api/common";
import { defineListQuery, listFilter, ListSearchSchema } from "@kit/core/contracts";

/**
 * Email template system — shared contract.
 *
 * Single source of truth for the template registry (which templates exist),
 * the admin preview payload (what the preview endpoint returns), and the
 * send result (what `EmailSenderService.send()` returns). Kept in
 * `@workspace/shared` so the API (`EmailPreviewController`, `EmailSenderService`)
 * and the admin preview page parse the exact same shapes.
 */

// ── Template keys ─────────────────────────────────────────────────────────

/**
 * Every email template in the system. Adding a template means adding a key
 * here AND a matching factory in `EMAIL_TEMPLATE_PREVIEWS` (the registry
 * completeness test fails otherwise).
 */
export const EmailTemplateKeySchema = z.enum([
	"verification",
	"password-reset",
	"magic-link",
	"password-changed",
	"account-locked",
	"welcome",
	"security-alert",
	"two-factor-enabled",
	"two-factor-disabled",
	"passkey-added",
	"passkey-removed",
	"admin-alert",
	"api-key-created",
	"reward-claim-otp",
	"referrer-reward-credited",
	"login-verification",
	"merchant-invite",
	"team-member-invite",
	"notification",
	"notification-digest",
	"broadcast",
]);

export type EmailTemplateKey = z.output<typeof EmailTemplateKeySchema>;

// ── Template metadata (list view) ─────────────────────────────────────────

/** Static metadata for one template — used by the admin preview list. */
export const EmailTemplateMetaSchema = z.object({
	key: EmailTemplateKeySchema,
	label: z.string().min(1),
	description: z.string().min(1),
	sampleTo: z.email(),
	/** The subject line rendered with the sample props — what the preview shows, known before it loads. */
	sampleSubject: z.string().min(1),
});

export type EmailTemplateMeta = z.output<typeof EmailTemplateMetaSchema>;

// ── Sample props (serialized for display) ────────────────────────────────

/** Serializable value allowed inside rendered sample props. */
export const EmailPreviewPropValueSchema = z.union([z.string(), z.number(), z.boolean(), z.null()]);

export type EmailPreviewPropValue = z.output<typeof EmailPreviewPropValueSchema>;

// ── Preview list response (admin index) ───────────────────────────────────

/** Envelope data for `GET /notifications/email-preview`. */
export const EmailPreviewListResponseSchema = z.object({
	templates: z.array(EmailTemplateMetaSchema),
});

export type EmailPreviewListResponse = z.output<typeof EmailPreviewListResponseSchema>;

// ── Preview payload (single template) ─────────────────────────────────────

/**
 * Full preview for one template: the rendered HTML + plain text, plus the
 * subject / recipient / preview-text so the admin page can show everything
 * without ever constructing a template itself.
 */
export const EmailPreviewSchema = z.object({
	key: EmailTemplateKeySchema,
	label: z.string().min(1),
	description: z.string().min(1),
	subject: z.string().min(1),
	to: z.email(),
	previewText: z.string().min(1),
	html: z.string().min(1),
	text: z.string().min(1),
	props: z.record(z.string(), EmailPreviewPropValueSchema),
});

export type EmailPreview = z.output<typeof EmailPreviewSchema>;

// ── Send result ───────────────────────────────────────────────────────────

/** Outcome of `EmailSenderService.send()`. Never throws — callers inspect this. */
export const EmailSendResultSchema = z.discriminatedUnion("ok", [
	z.object({
		ok: z.literal(true),
		id: z.string(),
		mode: z.enum(["send", "log-only", "noop", "queued"]),
	}),
	z.object({
		ok: z.literal(false),
		/**
		 * - `persistence` — the email log row could not be written, so nothing was sent;
		 * - `queue`       — the send could not be handed to the email queue (the log row is marked failed);
		 * - `undeliverable` — the recipient is at a reserved `.invalid` domain (RFC 2606) — every load-test
		 *   user is (ADR 068) — so nothing is written or sent.
		 */
		reason: z.enum(["invalid-props", "config", "timeout", "rate-limited", "api-error", "persistence", "queue", "undeliverable"]),
		detail: z.string().optional(),
	}),
]);

export type EmailSendResult = z.output<typeof EmailSendResultSchema>;

// A local Mailpit's send API (local development only — `EMAIL_PROVIDER=mailpit`): owned by `@kit/email`, whose
// `MailpitEmailTransport` sends with it.
export {
	MailpitAddressSchema,
	MailpitErrorResponseSchema,
	MailpitSendRequestSchema,
	MailpitSendResponseSchema,
	type MailpitAddress,
	type MailpitSendRequest,
	type MailpitSendResponse,
} from "@kit/email/contracts";

// ── Email log status (webhook updates) ────────────────────────────────────

/**
 * Lifecycle of one outbound email. `pending` is written BEFORE the provider is
 * called (so no email is ever sent without a log row); the send outcome moves
 * it to `sent` / `failed`, and the Resend webhook moves it forward from there.
 */
export const EmailLogStatusSchema = z.enum(["pending", "sent", "delivered", "bounced", "complained", "failed"]);

export type EmailLogStatus = z.output<typeof EmailLogStatusSchema>;

/**
 * What a verified delivery-webhook event did to its email log row (`email_delivery_events.outcome`):
 * `applied` moved the row forward; `stale` is older than (or a regression of) the row's newest
 * applied outcome; `unmatched` names an email this system never sent; `ignored` is a tracking
 * event that never changes the row. Mirrors the Prisma enum `EmailDeliveryOutcome`.
 */
export const DeliveryEventOutcomeSchema = z.enum(["applied", "stale", "unmatched", "ignored"]);

export type DeliveryEventOutcome = z.output<typeof DeliveryEventOutcomeSchema>;

// ── Resend webhook event (inbound delivery payload) ───────────────────────
// Owned by `@kit/resend` (its browser-safe `/contracts` entry). The API verifies the Standard Webhooks signature over
// the raw body first, then parses with `ResendWebhookEventSchema`; delivery events map to an `EmailLogStatus` through
// the kit's `resendDeliveryStatusOf`, and tracking / forwarding / delay events are acknowledged and ignored.
export {
	ResendDeliveryDetailSchema,
	ResendWebhookEventSchema,
	ResendWebhookEventTypeSchema,
	type ResendDeliveryDetail,
	type ResendWebhookEvent,
	type ResendWebhookEventType,
} from "@kit/resend/contracts";

// ── Email log entry (admin audit list) ────────────────────────────────────

/** One `email_logs` row as exposed to the admin panel. */
export const EmailLogEntrySchema = z.object({
	id: z.string().min(1),
	templateKey: EmailTemplateKeySchema,
	to: z.string().min(1),
	subject: z.string().min(1),
	status: EmailLogStatusSchema,
	resendId: z.string().nullable().optional(),
	error: z.string().nullable().optional(),
	createdAt: EpochMsSchema,
	updatedAt: EpochMsSchema,
});

export type EmailLogEntry = z.output<typeof EmailLogEntrySchema>;

// ── Email log create (API persistence) ────────────────────────────────────

const EmailLogMetadataValueSchema = z.union([z.string(), z.number(), z.boolean(), z.null()]);

/** Payload used to create a new `email_logs` row. */
export const EmailLogCreateSchema = z
	.object({
		templateKey: z.string().min(1),
		to: z.email(),
		subject: z.string().min(1),
		status: EmailLogStatusSchema,
		resendId: z.string().optional(),
		error: z.string().optional(),
		/** Send duration in ms — carried on the attempt event for the jobs view. */
		durationMs: z.number().int().nonnegative().optional(),
		metadata: z.record(z.string(), EmailLogMetadataValueSchema).optional(),
	})
	.strict();

export type EmailLogCreate = z.output<typeof EmailLogCreateSchema>;

/** `GET /notifications/email-log` list query (newest first) — see docs/technical/api/list-queries.md. */
export const emailLogListQuery = defineListQuery({
	sortable: ["createdAt", "subject", "to", "status"],
	defaultSort: [{ field: "createdAt", direction: "desc" }],
	filter: {
		status: listFilter.enumeration(EmailLogStatusSchema, { eq: true, in: true }),
		templateKey: listFilter.string({ eq: true, in: true }),
		createdAt: listFilter.epochMs({ gte: true, lte: true }),
	},
	params: { search: ListSearchSchema },
});
export const EmailLogListQuerySchema = emailLogListQuery.schema;
export type EmailLogListQuery = z.output<typeof EmailLogListQuerySchema>;
export type EmailLogListSortField = (typeof emailLogListQuery.sortable)[number];

// ── Resend webhook signature headers ──────────────────────────────────────

/** Raw webhook headers Resend signs (standard-webhooks / Svix naming). */
export const ResendWebhookHeadersSchema = z
	.object({
		id: z.string().min(1),
		timestamp: z.string().min(1),
		signature: z.string().min(1),
	})
	.strict();

export type ResendWebhookHeaders = z.output<typeof ResendWebhookHeadersSchema>;

// ── Resend webhook responses ──────────────────────────────────────────────

/** `GET /notifications/email-webhook` payload — explains the endpoint to a browser / health check (Resend only POSTs). */
export const EmailWebhookInfoResponseSchema = z.object({
	ok: z.literal(true),
	message: z.string(),
	method: z.literal("POST"),
	path: z.string(),
});

export type EmailWebhookInfoResponse = z.output<typeof EmailWebhookInfoResponseSchema>;

/** `POST /notifications/email-webhook` payload — the delivery event was accepted (Resend only checks the 200). */
export const EmailWebhookReceivedResponseSchema = z.object({
	received: z.literal(true),
});

export type EmailWebhookReceivedResponse = z.output<typeof EmailWebhookReceivedResponseSchema>;

/** RFC 2606's reserved top-level domain: an address under it can never receive mail (load-test users live there). */
export const UNDELIVERABLE_EMAIL_DOMAIN_SUFFIX = ".invalid";

/** Whether an address is under {@link UNDELIVERABLE_EMAIL_DOMAIN_SUFFIX}. */
export function isUndeliverableEmail(address: string): boolean {
	return address.trim().toLowerCase().endsWith(UNDELIVERABLE_EMAIL_DOMAIN_SUFFIX);
}
