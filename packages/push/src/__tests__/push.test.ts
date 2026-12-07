import type { ChannelSendResult } from "@kit/core";
import { EmailTransport, type EmailDeliveryReceipt, type OutboundEmail } from "@kit/email";
import { describe, expect, it } from "vitest";

import {
	DisabledPushSender,
	MAILPIT_PUSH_DOMAIN,
	MAILPIT_SILENT_SYNC_ID,
	MailpitPushSender,
	NativePushSender,
	type PlatformPushSender,
	type PushMessage,
	type SilentSyncMessage,
} from "../index";

const MESSAGE: PushMessage = {
	deliveryId: "d-1",
	deviceId: "dev-1",
	platform: "ANDROID",
	token: "tok",
	installationId: null,
	title: "New <reward>",
	body: "You earned 5 points & more",
	category: "REWARD",
	occurredAt: 1_764_842_400_000,
	data: { path: "/rewards/1" },
	collapseKey: null,
	badge: 3,
	imageUrl: "https://cdn.acme.test/r.png",
};
const SYNC: SilentSyncMessage = { platform: "IOS", token: "tok", installationId: null, deviceId: "dev-1", badge: 0 };

/** A platform sender answering a fixed outcome per call, recording which call it got. */
class RecordingPlatform implements PlatformPushSender {
	public readonly calls: string[] = [];

	public constructor(private readonly _name: string) {}

	public send(): Promise<ChannelSendResult> {
		this.calls.push("send");
		return Promise.resolve({ kind: "sent", providerMessageId: this._name });
	}

	public sendSilentSync(): Promise<ChannelSendResult> {
		this.calls.push("sync");
		return Promise.resolve({ kind: "sent", providerMessageId: `${this._name}-sync` });
	}
}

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

describe("DisabledPushSender", () => {
	it("answers disabled for both calls", async () => {
		const sender = new DisabledPushSender();
		await expect(sender.send()).resolves.toStrictEqual({ kind: "disabled" });
		await expect(sender.sendSilentSync()).resolves.toStrictEqual({ kind: "disabled" });
		expect({ provider: sender.provider, live: sender.live }).toStrictEqual({ provider: "none", live: false });
	});
});

describe("NativePushSender", () => {
	it("routes Android to the first sender and iOS to the second", async () => {
		const android = new RecordingPlatform("fcm");
		const ios = new RecordingPlatform("apns");
		const sender = new NativePushSender(android, ios);
		await expect(sender.send(MESSAGE)).resolves.toStrictEqual({ kind: "sent", providerMessageId: "fcm" });
		await expect(sender.send({ ...MESSAGE, platform: "IOS" })).resolves.toStrictEqual({ kind: "sent", providerMessageId: "apns" });
		await expect(sender.sendSilentSync(SYNC)).resolves.toStrictEqual({ kind: "sent", providerMessageId: "apns-sync" });
		await expect(sender.sendSilentSync({ ...SYNC, platform: "ANDROID" })).resolves.toStrictEqual({ kind: "sent", providerMessageId: "fcm-sync" });
		expect({ provider: sender.provider, live: sender.live, android: android.calls, ios: ios.calls }).toStrictEqual({
			provider: "native",
			live: true,
			android: ["send", "sync"],
			ios: ["send", "sync"],
		});
	});

	it("answers disabled for a platform without a sender", async () => {
		const sender = new NativePushSender(null, null);
		await expect(sender.send(MESSAGE)).resolves.toStrictEqual({ kind: "disabled" });
		await expect(sender.sendSilentSync(SYNC)).resolves.toStrictEqual({ kind: "disabled" });
	});
});

describe("MailpitPushSender", () => {
	it("files the notification as an escaped preview email to <device>@push.localhost", async () => {
		const transport = new RecordingTransport();
		const sender = new MailpitPushSender(transport, "noreply@acme.test");
		await expect(sender.send(MESSAGE)).resolves.toStrictEqual({ kind: "sent", providerMessageId: "m_1" });
		const [email] = transport.sent;
		const text = "You earned 5 points & more\n\ncategory: REWARD\npath: /rewards/1\nbadge: 3\nimage: https://cdn.acme.test/r.png";
		expect(email).toMatchObject({
			emailLogId: "d-1",
			templateKey: "push",
			to: `dev-1@${MAILPIT_PUSH_DOMAIN}`,
			subject: "[push android] New <reward>",
			text,
			html: "<p><strong>New &lt;reward&gt;</strong></p><pre>You earned 5 points &amp; more\n\ncategory: REWARD\npath: /rewards/1\nbadge: 3\nimage: https://cdn.acme.test/r.png</pre>",
		});
		expect({ provider: sender.provider, live: sender.live }).toStrictEqual({ provider: "mailpit", live: false });
	});

	it("leaves out a missing badge and picture, and answers a retryable failure when the inbox fails", async () => {
		const transport = new RecordingTransport();
		await new MailpitPushSender(transport, "a@acme.test").send({ ...MESSAGE, badge: null, imageUrl: null });
		const [email] = transport.sent;
		expect(email?.text).toBe("You earned 5 points & more\n\ncategory: REWARD\npath: /rewards/1");
		await expect(new MailpitPushSender(new RecordingTransport(new Error("down")), "a@acme.test").send(MESSAGE)).resolves.toStrictEqual({
			kind: "failed",
			retryable: true,
			error: "down",
		});
		await expect(new MailpitPushSender(new RecordingTransport(new Error("")), "a@acme.test").send(MESSAGE)).resolves.toMatchObject({
			error: "the preview inbox did not answer",
		});
	});

	it("answers sent for a sync push without sending anything", async () => {
		const transport = new RecordingTransport();
		await expect(new MailpitPushSender(transport, "a@acme.test").sendSilentSync()).resolves.toStrictEqual({ kind: "sent", providerMessageId: MAILPIT_SILENT_SYNC_ID });
		expect(transport.sent).toHaveLength(0);
	});
});
