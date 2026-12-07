// @kit/email — the provider-neutral email layer: the transport port and its errors, the responsive base template with
// its building blocks and theme, the RFC 8058 unsubscribe headers, and a "design your own template" starter. Providers
// are kits of their own (`@kit/resend`); product templates stay in the product.
export { BaseEmailTemplate, PREHEADER_FILLER, type EmailAttachmentSource, type EmailDetailRow, type EmailStep } from "./base-email-template";
export * from "./contracts/index";
export { accentPalettesFor, DEFAULT_EMAIL_THEME, type AccentPalette, type EmailDarkTheme, type EmailTheme } from "./email-theme";
export {
	EmailTransport,
	EmailTransportError,
	listUnsubscribeHeaders,
	type EmailDeliveryReceipt,
	type EmailTransportFailureKind,
	type EmailUnsubscribeLinks,
	type OutboundEmail,
	type OutboundEmailAttachment,
} from "./email-transport";
export { escapeHtml } from "./escape-html";
export { MAILPIT_EMAIL_LOG_ID_HEADER, MailpitEmailTransport, type MailpitEmailTransportOptions, type MailpitFetch } from "./mailpit-email.transport";
export { StarterEmailPropsSchema, StarterEmailTemplate, type StarterEmailProps } from "./starter-email.template";
