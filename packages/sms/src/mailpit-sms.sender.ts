import type { ChannelSendResult } from "@kit/core";
import { escapeHtml, type EmailTransport } from "@kit/email";

import { SmsSender, type SmsMessage } from "./sms-sender";

/** The local domain SMS previews are addressed to (`<e164>@sms.localhost`). */
export const MAILPIT_SMS_DOMAIN = "sms.localhost";
/** Characters of the SMS shown in the preview's subject line. */
const SUBJECT_PREVIEW_LENGTH = 60;

/**
 * Development SMS: each message lands in a local inbox as an email to `<e164>@sms.localhost`, so a developer (or an
 * agent) reads one-time codes there and every channel is visible in one place. Nothing reaches a phone.
 *
 * **How to use:** `new MailpitSmsSender(new MailpitEmailTransport({ baseUrl, timeoutMs }), "noreply@acme.test")`.
 * **Where to use:** local development and end-to-end tests.
 * **Design:** Adapter — an SMS sender over `@kit/email`'s transport port (DIP: any transport works); the text is
 * escaped in the HTML twin, so a `<` in a message cannot become markup.
 */
export class MailpitSmsSender extends SmsSender {
	public readonly provider: string = "mailpit";
	public readonly live: boolean = false;

	/**
	 * Keeps the transport and the preview's sender address.
	 *
	 * **How to use:** `new MailpitSmsSender(transport, from)`.
	 * **Where to use:** where the product binds its development SMS sender.
	 * **Design:** DIP — the transport is injected.
	 */
	public constructor(
		private readonly _transport: EmailTransport,
		private readonly _from: string,
	) {
		super();
	}

	/**
	 * Delivers the preview; a transport failure answers a retryable `failed`.
	 *
	 * **How to use:** `await sender.send({ deliveryId, to: "+60123456789", text })`.
	 * **Where to use:** through the port.
	 * **Design:** SRP — maps one SMS to one preview email.
	 */
	public async send(message: SmsMessage): Promise<ChannelSendResult> {
		try {
			const receipt = await this._transport.deliver({
				emailLogId: message.deliveryId,
				templateKey: "sms",
				from: this._from,
				to: `${message.to}@${MAILPIT_SMS_DOMAIN}`,
				subject: `[sms] ${message.text.slice(0, SUBJECT_PREVIEW_LENGTH)}`,
				html: `<pre>${escapeHtml(message.text)}</pre>`,
				text: message.text,
				cc: [],
				bcc: [],
				replyTo: undefined,
				headers: {},
				attachments: [],
			});
			return { kind: "sent", providerMessageId: receipt.providerMessageId };
		} catch (error: unknown) {
			// Only an Error's own message is kept: anything else rejected is never stringified.
			return { kind: "failed", retryable: true, error: error instanceof Error && error.message.length > 0 ? error.message : "the preview inbox did not answer" };
		}
	}
}
