// @kit/resend — Resend in Effect with a Promise façade: every documented operation of the sending side, an
// `EmailTransport` for `@kit/email`, and the webhook verifier and event mapping. Server-only.

export * from "./contracts";
export { ResendApi, type ResendProgram } from "./resend-api";
export { ResendClient } from "./resend-client";
export {
	RESEND_EMAIL_LOG_ID_TAG,
	ResendEmailTransport,
	resendFailureKindOf,
	resendFailureMessageOf,
	resendSendInputOf,
	type ResendEmailTransportOptions,
} from "./resend-email.transport";
export { RESEND_BASE_URL, resendEndpoint, ResendOptionsSchema, type ResendOptions, type ResendOptionsInput } from "./resend-options";
export * from "./resend-schemas";
export { resendDeliveryDetailOf, resendDeliveryStatusOf, resendTagOf, resendWebhookVerifier } from "./resend-webhooks";
