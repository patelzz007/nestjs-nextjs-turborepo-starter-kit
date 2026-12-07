import { EmailTransport, EmailTransportError, type EmailDeliveryReceipt, type EmailTransportFailureKind, type OutboundEmail } from "@kit/email";
import type { VendorCallError } from "@kit/effect";

import type { ResendClient } from "./resend-client";
import type { ResendSendEmailInput } from "./resend-schemas";

/** The tag every email is sent with by default: Resend echoes tags in its webhooks, so an event finds its log row. */
export const RESEND_EMAIL_LOG_ID_TAG = "email_log_id";

/** HTTP 409: Resend's answer to two concurrent sends with the same idempotency key (worth retrying later). */
const HTTP_CONFLICT = 409;

/**
 * Resend error names that never succeed on a retry: a bad payload, bad credentials, an account limit, or an
 * idempotency key reused for another payload. Every other name (`concurrent_idempotent_requests`, …) is transient.
 */
const NON_RETRYABLE_RESEND_ERRORS: ReadonlySet<string> = new Set([
	"validation_error",
	"missing_api_key",
	"invalid_api_key",
	"restricted_api_key",
	"invalid_from_address",
	"missing_required_field",
	"invalid_parameter",
	"invalid_attachment",
	"invalid_access",
	"invalid_region",
	"not_found",
	"method_not_allowed",
	"security_error",
	"invalid_idempotency_key",
	"invalid_idempotent_request",
	"monthly_quota_exceeded",
	"daily_quota_exceeded",
]);

/** How the transport tags and keys each send. */
export interface ResendEmailTransportOptions {
	/** The tag name that carries the email log id (default {@link RESEND_EMAIL_LOG_ID_TAG}). */
	readonly logIdTag?: string;
	/** The idempotency key of a send (default `email-log/<emailLogId>`). */
	readonly idempotencyKeyOf?: (email: OutboundEmail) => string;
}

/**
 * The Resend error name in a refusal's body (`{"statusCode":422,"message":"…","name":"validation_error"}`), or null
 * when the body names none (the body may be cut short, so it is searched rather than parsed).
 *
 * **Design:** SRP — one extraction; a fresh pattern per call, so no `lastIndex` state is shared.
 */
function resendErrorNameOf(reason: string): string | null {
	return /"name"\s*:\s*"(?<name>[a-z_]+)"/u.exec(reason)?.groups?.name ?? null;
}

/**
 * A failed send in words for the product's log: Resend's own message for a refusal (`The 'to' field is invalid`), when
 * the body still holds it, and the failure's kind otherwise. Never the request, so no address or key reaches a log.
 *
 * **How to use:** `resendFailureMessageOf(error)`.
 * **Where to use:** the message of the `EmailTransportError` a failed send rejects with.
 * **Design:** SRP — wording only; a fresh pattern per call.
 */
export function resendFailureMessageOf(error: VendorCallError): string {
	if (error._tag !== "VendorRejectedError") {
		return `Resend call failed (${error._tag})`;
	}
	const message = /"message"\s*:\s*"(?<message>(?:[^"\\]|\\.)*)"/u.exec(error.reason)?.groups?.message;
	return message === undefined ? `Resend refused the email (HTTP ${String(error.status)})` : `Resend refused the email: ${message}`;
}

/**
 * A vendor error → how the product should treat it. A refusal is judged by Resend's error name, or by its status when
 * the name is missing (409 is a concurrent send, every other 4xx a refusal); a 429 is a rate limit; a timeout, a lost
 * connection, a 5xx or an unreadable answer may pass on a retry.
 *
 * **How to use:** `resendFailureKindOf(error)`.
 * **Where to use:** translating a failed Resend call into an `EmailTransportError`.
 * **Design:** SRP — classification only; the `default` treats unknown kinds as transient (fail towards retrying a send
 * keyed for idempotency).
 */
export function resendFailureKindOf(error: VendorCallError): EmailTransportFailureKind {
	switch (error._tag) {
		case "VendorRateLimitedError":
			return "rate-limited";
		case "VendorRejectedError": {
			const name = resendErrorNameOf(error.reason);
			if (name === null) {
				return error.status === HTTP_CONFLICT ? "transient" : "rejected";
			}
			return NON_RETRYABLE_RESEND_ERRORS.has(name) ? "rejected" : "transient";
		}
		default:
			return "transient";
	}
}

/**
 * A rendered email in Resend's send shape: the log id tag, and only the optional parts the email has.
 *
 * **How to use:** `resendSendInputOf(email, "email_log_id")`.
 * **Where to use:** {@link ResendEmailTransport}; a product sending through `ResendApi.sendEmail` itself.
 * **Design:** SRP — one mapping, pure.
 */
export function resendSendInputOf(email: OutboundEmail, logIdTag: string): ResendSendEmailInput {
	return {
		from: email.from,
		to: email.to,
		subject: email.subject,
		html: email.html,
		text: email.text,
		tags: [{ name: logIdTag, value: email.emailLogId }],
		...(email.cc.length > 0 ? { cc: [...email.cc] } : {}),
		...(email.bcc.length > 0 ? { bcc: [...email.bcc] } : {}),
		...(email.replyTo === undefined ? {} : { reply_to: email.replyTo }),
		...(Object.keys(email.headers).length === 0 ? {} : { headers: { ...email.headers } }),
		...(email.attachments.length === 0
			? {}
			: { attachments: email.attachments.map((file) => ({ filename: file.filename, content_type: file.contentType, content: file.contentBase64 })) }),
	};
}

/**
 * Delivers through Resend's REST API. Each send carries an idempotency key (the email log id by default), so a retry
 * after a timeout replays the first result instead of sending twice; the kit's call policy retries transient failures
 * inside `deliver`. Every failure becomes an `EmailTransportError` of the right kind.
 *
 * **How to use:** `const transport = new ResendEmailTransport(new ResendClient({ apiKey }));`
 * `const { providerMessageId } = await transport.deliver(email);`.
 * **Where to use:** the product's email delivery step, bound behind `@kit/email`'s `EmailTransport` port.
 * **Design:** Inheritance / LSP — a drop-in `EmailTransport`; DIP — sends through an injected {@link ResendClient};
 * OCP — the tag and idempotency key are options.
 */
export class ResendEmailTransport extends EmailTransport {
	public readonly provider = "resend";
	private readonly _logIdTag: string;
	private readonly _idempotencyKeyOf: (email: OutboundEmail) => string;

	/**
	 * Keeps the client and the tagging options.
	 *
	 * **How to use:** `new ResendEmailTransport(client)` or `new ResendEmailTransport(client, { logIdTag: "log" })`.
	 * **Where to use:** once, where the product binds its email transport.
	 * **Design:** DIP — the client is injected.
	 */
	public constructor(
		private readonly _client: ResendClient,
		options: ResendEmailTransportOptions = {},
	) {
		super();
		this._logIdTag = options.logIdTag ?? RESEND_EMAIL_LOG_ID_TAG;
		this._idempotencyKeyOf = options.idempotencyKeyOf ?? ((email: OutboundEmail): string => `email-log/${email.emailLogId}`);
	}

	/**
	 * Sends the email; resolves with Resend's message id, or rejects with an `EmailTransportError`.
	 *
	 * **How to use:** `await transport.deliver(email)`.
	 * **Where to use:** the product's delivery step.
	 * **Design:** SRP — composes the mapping, the call and the failure translation.
	 */
	public async deliver(email: OutboundEmail): Promise<EmailDeliveryReceipt> {
		const sent = await this._client.runWith(
			(api) => api.sendEmail(resendSendInputOf(email, this._logIdTag), this._idempotencyKeyOf(email)),
			(error: VendorCallError): Error => new EmailTransportError(resendFailureMessageOf(error), resendFailureKindOf(error), { cause: error }),
		);
		return { providerMessageId: sent.id };
	}
}
