import { TwilioSignatureVerifier, type WebhookSignatureVerifier } from "@kit/signature";
import { z } from "zod";

// Twilio posts form-encoded callbacks signed in `X-Twilio-Signature` (HMAC-SHA1 of the full URL plus the sorted form
// fields, under the Auth Token). Verify first; only a verified body is parsed with the schemas below.

/** The fields of a status callback (`StatusCallback` of a sent message). */
export const TwilioStatusCallbackSchema = z.object({ MessageSid: z.string(), MessageStatus: z.string(), ErrorCode: z.string().optional() });
export type TwilioStatusCallback = z.output<typeof TwilioStatusCallbackSchema>;

/** The fields of an inbound message (someone texted the product's number). */
export const TwilioInboundMessageSchema = z.object({ From: z.string(), Body: z.string() });
export type TwilioInboundMessage = z.output<typeof TwilioInboundMessageSchema>;

/** Twilio's standard opt-out keywords (a Messaging Service also blocks the number on its side). */
export const TWILIO_OPT_OUT_KEYWORDS: readonly string[] = ["STOP", "STOPALL", "UNSUBSCRIBE", "CANCEL", "END", "QUIT"];

/**
 * The verifier of one Twilio callback route.
 *
 * **How to use:** `twilioWebhookVerifier(authToken, "https://api.acme.test/v1/webhooks/twilio/status").verify({ headers, rawBody })`.
 * **Where to use:** each Twilio callback route, with the exact public URL Twilio posts to.
 * **Design:** Factory — names the scheme Twilio uses, so a product never picks it by hand.
 */
export function twilioWebhookVerifier(authToken: string, publicUrl: string): WebhookSignatureVerifier {
	return new TwilioSignatureVerifier(authToken, publicUrl);
}

/**
 * Whether an inbound message is an opt-out (one of {@link TWILIO_OPT_OUT_KEYWORDS}, any case, surrounding space
 * ignored).
 *
 * **How to use:** `if (isTwilioOptOut(inbound.Body)) suppress(inbound.From)`.
 * **Where to use:** the inbound-message callback.
 * **Design:** SRP — one rule, pure.
 */
export function isTwilioOptOut(body: string): boolean {
	return TWILIO_OPT_OUT_KEYWORDS.includes(body.trim().toUpperCase());
}
