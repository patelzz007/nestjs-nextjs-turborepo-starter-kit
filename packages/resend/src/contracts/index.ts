// @kit/resend/contracts — Zod schemas of Resend's webhook payloads, no Node code (R8): web and mobile may import them.
import { z } from "zod";

/**
 * Event types Resend can POST to an email webhook. Delivery events map to a delivery status (`resendDeliveryStatusOf`);
 * the tracking events (`email.opened`, `email.clicked`) and `email.forwarded` / `email.delivery_delayed` carry no
 * status a product records.
 */
export const ResendWebhookEventTypeSchema = z.enum([
	"email.sent",
	"email.delivered",
	"email.bounced",
	"email.complained",
	"email.failed",
	"email.delivery_delayed",
	"email.opened",
	"email.clicked",
	"email.forwarded",
]);
export type ResendWebhookEventType = z.output<typeof ResendWebhookEventTypeSchema>;

/**
 * The `bounce` or `complaint` sub-object of a delivery webhook. Resend's wire format uses `bounce_type` /
 * `complaint_type`; its SDK models use `type` / `subType` / `message`. Both are covered; unknown fields are kept.
 */
export const ResendDeliveryDetailSchema = z
	.object({
		bounce_type: z.string().optional(),
		complaint_type: z.string().optional(),
		type: z.string().optional(),
		message: z.string().optional(),
		reason: z.string().optional(),
		subType: z.string().optional(),
	})
	.loose();
export type ResendDeliveryDetail = z.output<typeof ResendDeliveryDetailSchema>;

/**
 * One delivery event as Resend POSTs it. Verify the Standard Webhooks signature over the raw body first (the signature
 * is the gate); only then parse with this. `data` is loose: Resend sends more fields than a product needs.
 */
export const ResendWebhookEventSchema = z
	.object({
		type: ResendWebhookEventTypeSchema,
		/** When Resend observed the event (ISO-8601): orders events that arrive out of order. */
		created_at: z.iso.datetime({ offset: true }),
		data: z
			.object({
				/** The Resend id of the outbound email this event is about. */
				email_id: z.string().min(1),
				/** Tags set at send time (the transport tags every email with the product's email log id). */
				tags: z.record(z.string(), z.string()).optional(),
				bounce: ResendDeliveryDetailSchema.optional(),
				complaint: ResendDeliveryDetailSchema.optional(),
			})
			.loose(),
	})
	.loose();
export type ResendWebhookEvent = z.output<typeof ResendWebhookEventSchema>;

/** The delivery status a Resend event moves an email to. */
export const ResendDeliveryStatusSchema = z.enum(["sent", "delivered", "bounced", "complained", "failed"]);
export type ResendDeliveryStatus = z.output<typeof ResendDeliveryStatusSchema>;
