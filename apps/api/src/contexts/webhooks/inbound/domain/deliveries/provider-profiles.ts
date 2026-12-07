// ============================================
// provider-profiles.ts - Every inbound provider's delivery identity (ADR 081 §Delivery ids)
// ============================================
// | Provider        | Delivery id                                              | Signed?                     |
// |-----------------|----------------------------------------------------------|-----------------------------|
// | GitHub          | `X-GitHub-Delivery`                                      | no (GitHub signs the body)  |
// | Resend (Svix)   | `webhook-id` / `svix-id`                                 | yes (part of the signature) |
// | Twilio status  | `status:MessageSid:MessageStatus` (form fields)          | yes                         |
// | Twilio inbound  | `inbound:MessageSid` (form fields)                       | yes                         |
// | Notion          | the event's `id` (JSON)                                  | yes                         |
//
// GitHub's id is the one header it does not sign, so a captured delivery replayed under a new id is
// processed again — harmless, because GitHub's handler is idempotent on its own effect (ADR 052).
//
// The payment gateways' identities (Billplz `id:state:paid:paid_at`, CHIP `id:status:updated_on`, HitPay
// `id:status:updated_at`, the fake gateway `id:status`) are read by `@kit/payment-gateway`; the payments context
// turns them into profiles (`payment-callback-profiles.ts`).

import { formFields, presentHeader, standardWebhookHeaders, type InboundWebhookRequest } from "@kit/signature";
import { JsonValueSchema } from "@workspace/shared";
import { z } from "zod";

import { deliveryIdOf, eventTypeOf, type InboundWebhookEnvelope, type InboundWebhookProfile } from "./inbound-webhook-profile";

/** A verified body that is not JSON reads as nothing, never as a crash. */
function jsonBody(rawBody: Buffer): z.output<typeof JsonValueSchema> | null {
	try {
		return JsonValueSchema.parse(JSON.parse(rawBody.toString("utf8")));
	} catch {
		return null;
	}
}

const NO_ENVELOPE: InboundWebhookEnvelope = { deliveryId: null, eventType: null };

export const GITHUB_WEBHOOK_PROFILE: InboundWebhookProfile = {
	provider: "GITHUB",
	envelopeOf: (request: InboundWebhookRequest): InboundWebhookEnvelope => ({
		deliveryId: deliveryIdOf([presentHeader(request.headers, "x-github-delivery")]),
		eventType: eventTypeOf(presentHeader(request.headers, "x-github-event")),
	}),
};

const ResendEventSchema = z.object({ type: z.string() });

export const RESEND_WEBHOOK_PROFILE: InboundWebhookProfile = {
	provider: "RESEND",
	envelopeOf: (request: InboundWebhookRequest): InboundWebhookEnvelope => {
		const event = ResendEventSchema.safeParse(jsonBody(request.rawBody));
		return { deliveryId: deliveryIdOf([standardWebhookHeaders(request.headers).id]), eventType: event.success ? eventTypeOf(event.data.type) : null };
	},
};

const NotionEventEnvelopeSchema = z.object({ id: z.string(), type: z.string() });

/** Notion's event id is in the signed body, and a retry repeats it (ADR 084). */
export const NOTION_WEBHOOK_PROFILE: InboundWebhookProfile = {
	provider: "NOTION",
	envelopeOf: (request: InboundWebhookRequest): InboundWebhookEnvelope => {
		const event = NotionEventEnvelopeSchema.safeParse(jsonBody(request.rawBody));
		return event.success ? { deliveryId: deliveryIdOf([event.data.id]), eventType: eventTypeOf(event.data.type) } : NO_ENVELOPE;
	},
};

/** Twilio status callbacks and inbound messages share one provider; their ids never collide (different prefixes). */
const TWILIO_STATUS_KIND = "status";
const TWILIO_INBOUND_KIND = "inbound";

export const TWILIO_STATUS_CALLBACK_PROFILE: InboundWebhookProfile = {
	provider: "TWILIO",
	envelopeOf: (request: InboundWebhookRequest): InboundWebhookEnvelope => {
		const fields = formFields(request.rawBody);
		const status = fields.get("MessageStatus");
		return {
			deliveryId: deliveryIdOf([TWILIO_STATUS_KIND, fields.get("MessageSid"), status]),
			eventType: status === undefined ? null : eventTypeOf(`${TWILIO_STATUS_KIND}.${status}`),
		};
	},
};

export const TWILIO_INBOUND_MESSAGE_PROFILE: InboundWebhookProfile = {
	provider: "TWILIO",
	envelopeOf: (request: InboundWebhookRequest): InboundWebhookEnvelope => ({
		deliveryId: deliveryIdOf([TWILIO_INBOUND_KIND, formFields(request.rawBody).get("MessageSid")]),
		eventType: TWILIO_INBOUND_KIND,
	}),
};
