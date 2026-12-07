// @kit/email/contracts — Zod schemas only: no Node code, so web and mobile can import this entry (R8).
import { z } from "zod";

/** The tone of a message: colours the eyebrow's dot and the tinted blocks. */
export const EmailAccentSchema = z.enum(["green", "indigo", "red", "amber", "sky"]);
export type EmailAccent = z.output<typeof EmailAccentSchema>;

/** A call-to-action button: a label and an absolute URL. */
export const EmailCtaSchema = z.object({ label: z.string().min(1), href: z.url() }).strict();
export type EmailCta = z.output<typeof EmailCtaSchema>;

/** The product's branding, injected at render time (never read from the environment by a template). */
export const EmailRenderContextSchema = z
	.object({
		appName: z.string().min(1),
		appUrl: z.url(),
		supportEmail: z.email().optional(),
	})
	.strict();
export type EmailRenderContext = z.output<typeof EmailRenderContextSchema>;

// ── Mailpit (a local inbox for development: https://mailpit.axllent.org/docs/api-v1/) ───────────────────────────────

/** One address in Mailpit's send body. */
export const MailpitAddressSchema = z.object({ Email: z.email() });
export type MailpitAddress = z.output<typeof MailpitAddressSchema>;

/**
 * The body of Mailpit's `POST /api/v1/send`. Mailpit takes To / Cc / ReplyTo as address objects but Bcc as plain
 * strings; the keys are Mailpit's own (PascalCase).
 */
export const MailpitSendRequestSchema = z.object({
	From: MailpitAddressSchema,
	To: z.array(MailpitAddressSchema).min(1),
	Cc: z.array(MailpitAddressSchema),
	Bcc: z.array(z.email()),
	ReplyTo: z.array(MailpitAddressSchema),
	Subject: z.string(),
	Text: z.string(),
	HTML: z.string(),
	Tags: z.array(z.string().min(1)),
	Headers: z.record(z.string(), z.string()),
	/** Files sent inside the message, each base64-encoded. */
	Attachments: z.array(z.object({ Filename: z.string().min(1), ContentType: z.string().min(1), Content: z.string().min(1) })),
});
export type MailpitSendRequest = z.output<typeof MailpitSendRequestSchema>;

/** Mailpit's answer to an accepted send: `ID` is its own message id. */
export const MailpitSendResponseSchema = z.object({ ID: z.string().min(1) }).loose();
export type MailpitSendResponse = z.output<typeof MailpitSendResponseSchema>;

/** Mailpit's error answer (`{ "Error": "…" }`); anything else is reported by its HTTP status. */
export const MailpitErrorResponseSchema = z.object({ Error: z.string() }).loose();
