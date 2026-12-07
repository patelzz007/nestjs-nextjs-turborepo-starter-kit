import type { ChannelSendResult } from "@kit/core";
import { escapeHtml, type EmailTransport } from "@kit/email";

import { PushSender, type PushMessage } from "./push-sender";

/** The local domain push previews are addressed to (`<device id>@push.localhost`). */
export const MAILPIT_PUSH_DOMAIN = "push.localhost";
/** What a sync push answers in preview: there is nothing to show for it. */
export const MAILPIT_SILENT_SYNC_ID = "mailpit-silent";

/**
 * Development push: each notification lands in a local inbox as a small email to `<device id>@push.localhost` (its
 * title, body, kind, data, badge and picture), so every channel is visible in one place. Nothing reaches a device.
 *
 * **How to use:** `new MailpitPushSender(new MailpitEmailTransport({ baseUrl, timeoutMs }), "noreply@acme.test")`.
 * **Where to use:** local development and end-to-end tests.
 * **Design:** Adapter — a push sender over `@kit/email`'s transport port (DIP); every value is escaped in the HTML.
 */
export class MailpitPushSender extends PushSender {
	public readonly provider: string = "mailpit";
	public readonly live: boolean = false;

	/**
	 * Keeps the transport and the preview's sender address.
	 *
	 * **How to use:** `new MailpitPushSender(transport, from)`.
	 * **Where to use:** where the product binds its development push sender.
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
	 * **How to use:** through the port.
	 * **Where to use:** through the port.
	 * **Design:** SRP — maps one notification to one preview email.
	 */
	public async send(message: PushMessage): Promise<ChannelSendResult> {
		const lines = [
			message.body,
			"",
			`category: ${message.category}`,
			...Object.entries(message.data).map(([key, value]: [string, string]): string => `${key}: ${value}`),
			...(message.badge === null ? [] : [`badge: ${String(message.badge)}`]),
			...(message.imageUrl === null ? [] : [`image: ${message.imageUrl}`]),
		];
		const text = lines.join("\n");
		try {
			const receipt = await this._transport.deliver({
				emailLogId: message.deliveryId,
				templateKey: "push",
				from: this._from,
				to: `${message.deviceId}@${MAILPIT_PUSH_DOMAIN}`,
				subject: `[push ${message.platform.toLowerCase()}] ${message.title}`,
				html: `<p><strong>${escapeHtml(message.title)}</strong></p><pre>${escapeHtml(text)}</pre>`,
				text,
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

	/**
	 * Answers `sent`: a sync push has nothing to preview.
	 *
	 * **How to use:** through the port.
	 * **Where to use:** through the port.
	 * **Design:** Null Object for the sync half.
	 */
	public sendSilentSync(): Promise<ChannelSendResult> {
		return Promise.resolve({ kind: "sent", providerMessageId: MAILPIT_SILENT_SYNC_ID });
	}
}
