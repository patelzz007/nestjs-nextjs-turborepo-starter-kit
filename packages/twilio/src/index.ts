// @kit/twilio — Twilio Messaging in Effect with a Promise façade: messages and media, Messaging Services and their
// sender pools, Lookup; an `SmsSender` for `@kit/sms`; the callback verifier, schemas and opt-out keywords. Server-only.

export { TwilioApi, type TwilioProgram } from "./twilio-api";
export { TwilioClient } from "./twilio-client";
export {
	TWILIO_API_BASE_URL,
	TWILIO_LOOKUPS_BASE_URL,
	TWILIO_MESSAGING_BASE_URL,
	twilioEndpoint,
	TwilioOptionsSchema,
	type TwilioOptions,
	type TwilioOptionsInput,
} from "./twilio-options";
export * from "./twilio-schemas";
export { TWILIO_INVALID_NUMBER_CODES, twilioSendOutcomeOf, TwilioSmsSender, type TwilioSmsSettings } from "./twilio-sms.sender";
export {
	isTwilioOptOut,
	TWILIO_OPT_OUT_KEYWORDS,
	TwilioInboundMessageSchema,
	TwilioStatusCallbackSchema,
	twilioWebhookVerifier,
	type TwilioInboundMessage,
	type TwilioStatusCallback,
} from "./twilio-webhooks";
