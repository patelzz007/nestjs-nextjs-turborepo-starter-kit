// @kit/signature: webhook and callback signature checks over the exact bytes received (ADR 081). No dependencies:
// `node:crypto` only. Each scheme is a verifier keyed with the provider's secret or public key, answering VALID,
// MISSING or INVALID; nothing in a body is read as trusted before VALID.

export { formFields } from "./form-fields";
export { inboundWebhookRequest, presentHeader, type InboundWebhookHeaders, type InboundWebhookRequest } from "./inbound-webhook-request";
export {
	constantTimeEquals,
	invalidSignature,
	missingSignature,
	VALID_SIGNATURE,
	type EpochMsSource,
	type RejectedSignatureCheck,
	type SignatureCheck,
	type WebhookSignatureVerifier,
} from "./signature-check";
export { HmacSha256HeaderVerifier, hmacSha256HeaderSignature, type HmacSha256HeaderScheme } from "./signatures/hmac-sha256-header.signature";
export { RsaHeaderVerifier, RsaSha256HeaderVerifier, type RsaSignatureDigest } from "./signatures/rsa-sha256-header.signature";
export {
	missingStandardWebhookHeaders,
	STANDARD_WEBHOOKS_TOLERANCE_SECONDS,
	StandardWebhooksVerifier,
	standardWebhookHeaders,
	type StandardWebhookHeaders,
} from "./signatures/standard-webhooks.signature";
export { TWILIO_SIGNATURE_HEADER, TwilioSignatureVerifier, twilioSignature } from "./signatures/twilio-request.signature";
