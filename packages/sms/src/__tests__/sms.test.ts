import { EmailTransport, type EmailDeliveryReceipt, type OutboundEmail } from "@kit/email";
import { describe, expect, it } from "vitest";

import { DisabledSmsSender, MAILPIT_SMS_DOMAIN, MailpitSmsSender, SmsSender, type SmsMessage } from "../index";

const MESSAGE: SmsMessage = { deliveryId: "d-1", to: "+60123456789", text: "Your code is <123456> & it expires soon — do not share it with anyone at all" };

/** A transport that records what it was given, or fails with the given error. */
class RecordingTransport extends EmailTransport {
	public readonly provider = "recording";
	public readonly sent: OutboundEmail[] = [];

	public constructor(private readonly _failure: Error | null = null) {
		super();
	}

	public deliver(email: OutboundEmail): Promise<EmailDeliveryReceipt> {
		this.sent.push(email);
		return this._failure === null ? Promise.resolve({ providerMessageId: "m_1" }) : Promise.reject(this._failure);
	}
}

describe("DisabledSmsSender", () => {
	it("answers disabled and is not live", async () => {
		const sender: SmsSender = new DisabledSmsSender();
		await expect(sender.send(MESSAGE)).resolves.toStrictEqual({ kind: "disabled" });
		expect({ provider: sender.provider, live: sender.live }).toStrictEqual({ provider: "none", live: false });
	});
});

describe("MailpitSmsSender", () => {
	it("files the SMS as an email to <number>@sms.localhost, escaped in HTML, previewed in the subject", async () => {
		const transport = new RecordingTransport();
		const sender = new MailpitSmsSender(transport, "noreply@acme.test");
		await expect(sender.send(MESSAGE)).resolves.toStrictEqual({ kind: "sent", providerMessageId: "m_1" });
		const [email] = transport.sent;
		expect(email).toMatchObject({
			emailLogId: "d-1",
			templateKey: "sms",
			from: "noreply@acme.test",
			to: `+60123456789@${MAILPIT_SMS_DOMAIN}`,
			subject: `[sms] ${MESSAGE.text.slice(0, 60)}`,
			html: "<pre>Your code is &lt;123456&gt; &amp; it expires soon — do not share it with anyone at all</pre>",
			text: MESSAGE.text,
		});
		expect({ provider: sender.provider, live: sender.live }).toStrictEqual({ provider: "mailpit", live: false });
	});

	it("answers a retryable failure when the inbox does not take it", async () => {
		await expect(new MailpitSmsSender(new RecordingTransport(new Error("Mailpit is not reachable")), "a@acme.test").send(MESSAGE)).resolves.toStrictEqual({
			kind: "failed",
			retryable: true,
			error: "Mailpit is not reachable",
		});
		await expect(new MailpitSmsSender(new RecordingTransport(new Error("")), "a@acme.test").send(MESSAGE)).resolves.toMatchObject({
			error: "the preview inbox did not answer",
		});
	});
});
