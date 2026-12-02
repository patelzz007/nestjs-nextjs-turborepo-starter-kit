import { epochMs, type EpochMs, type JsonObject, type NotificationChannel } from "@workspace/shared";
import { describe, expect, it } from "vitest";

import type { ChannelSendResult, PushMessage, PushSender, SmsMessage, SmsSender } from "../ports/channel-senders.port";
import type { NotificationRecipientProfile, StoredNotification } from "../ports/notification-store.port";
import type { PushTokenCipher } from "../ports/push-token-cipher.port";
import { CHANNEL_DELIVERY_MAX_ATTEMPTS, ChannelDelivery, RetryableChannelFailure } from "../services/channel-delivery";
import { InMemoryNotificationStore } from "./fakes/in-memory-notification.store";
import { InMemoryEmailLogs, notificationsScope, RecordingNotificationsUnitOfWork } from "./fakes/notifications.fakes";
import { findTypeWithTestTypes, SECRET_PUSH_NOTIFICATION } from "./fakes/test-notification-types";

const NOW = Date.UTC(2026, 10, 1, 9);
const USER_ID = "0193f2c4-0000-7000-8000-0000000000a1";
const NOTIFICATION_ID = "0193f2c4-0000-7000-8000-0000000000b1";
const DELIVERY_ID = "0193f2c4-0000-7000-8000-0000000000c1";
const DEVICE_ID = "0193f2c4-0000-7000-8000-0000000000d1";
const PHONE = "+60123456789";
const SIGN_IN_PAYLOAD: JsonObject = { device: "Chrome on macOS", location: null, signedInAt: 1 };
const CODE_PAYLOAD: JsonObject = { code: "482913" };

class ScriptedPush implements PushSender {
	public readonly provider = "fcm";
	public readonly live = true;
	public readonly sent: PushMessage[] = [];

	public constructor(private readonly result: ChannelSendResult) {}

	public send(message: PushMessage): Promise<ChannelSendResult> {
		this.sent.push(message);
		return Promise.resolve(this.result);
	}

	public sendSilentSync(): Promise<ChannelSendResult> {
		return Promise.reject(new Error("silent sync is not used here"));
	}
}

class ScriptedSms implements SmsSender {
	public readonly provider = "twilio";
	public readonly live = true;
	public readonly sent: SmsMessage[] = [];

	public constructor(private readonly result: ChannelSendResult) {}

	public send(message: SmsMessage): Promise<ChannelSendResult> {
		this.sent.push(message);
		return Promise.resolve(this.result);
	}
}

/** `enc:<label>:<value>`, reversible. */
class LabelCipher implements PushTokenCipher {
	public constructor(public readonly available: boolean) {}

	public encrypt(plaintext: string, label: string): string {
		return `enc:${label}:${plaintext}`;
	}

	public decrypt(ciphertext: string, label: string): string {
		return ciphertext.replace(`enc:${label}:`, "");
	}
}

const PROFILE: NotificationRecipientProfile = {
	userId: USER_ID,
	fullName: "Ada Lovelace",
	email: "ada@example.com",
	emailVerified: true,
	phone: PHONE,
	phoneVerified: true,
	locale: "en",
	isDeleted: false,
	isActive: true,
	surfaces: ["CUSTOMER"],
	memberTenantIds: [],
};

interface Setup {
	readonly typeKey: string;
	readonly payload: JsonObject;
	readonly channel: Extract<NotificationChannel, "PUSH" | "SMS">;
	readonly notification?: Partial<StoredNotification> | null;
	readonly profile?: NotificationRecipientProfile | null;
	readonly attempts?: number;
	readonly status?: "QUEUED" | "SENT";
	readonly device?: "active" | "revoked" | "none";
	readonly cipher?: boolean;
	readonly sent?: ChannelSendResult;
}

interface Fixture {
	readonly delivery: ChannelDelivery;
	readonly store: InMemoryNotificationStore;
	readonly push: ScriptedPush;
	readonly sms: ScriptedSms;
}

function fixture(setup: Setup): Fixture {
	const store = new InMemoryNotificationStore((): number => NOW);
	if (setup.notification !== null) {
		store.notifications.set(NOTIFICATION_ID, {
			id: NOTIFICATION_ID,
			recipientUserId: USER_ID,
			contactAddress: null,
			tenantId: null,
			typeKey: setup.typeKey,
			category: "SECURITY",
			payload: setup.payload,
			locale: "fr",
			broadcastId: null,
			fannedOutAt: NOW,
			notBefore: null,
			createdAt: NOW,
			attachment: null,
			...setup.notification,
		});
	}
	const profile = setup.profile === undefined ? PROFILE : setup.profile;
	if (profile !== null) {
		store.profiles.set(USER_ID, profile);
	}
	if (setup.device !== "none") {
		store.devices.set(DEVICE_ID, {
			id: DEVICE_ID,
			userId: USER_ID,
			platform: "ANDROID",
			surface: "CUSTOMER",
			tokenCiphertext: `enc:${DEVICE_ID}:token-1`,
			installationIdCiphertext: null,
			deviceLabel: "Pixel",
			revokedAt: setup.device === "revoked" ? NOW : null,
			revokedReason: null,
		});
	}
	store.deliveries.push({
		id: DELIVERY_ID,
		notificationId: NOTIFICATION_ID,
		recipientUserId: USER_ID,
		tenantId: null,
		typeKey: setup.typeKey,
		channel: setup.channel,
		status: setup.status ?? "QUEUED",
		reason: null,
		heldUntil: null,
		maskedDestination: null,
		pushDeviceId: setup.device === "none" ? null : DEVICE_ID,
		providerMessageId: null,
		attempts: setup.attempts ?? 0,
		lastError: null,
		reasonNow: null,
	});
	const sent = setup.sent ?? { kind: "sent", providerMessageId: "provider-1" };
	const push = new ScriptedPush(sent);
	const sms = new ScriptedSms(sent);
	const uow = new RecordingNotificationsUnitOfWork(notificationsScope(new InMemoryEmailLogs(), undefined, store));
	const delivery = new ChannelDelivery({
		uow,
		clock: { now: (): EpochMs => epochMs(NOW) },
		push,
		sms,
		cipher: new LabelCipher(setup.cipher ?? true),
		renderContext: { appName: "Starter", webUrl: "https://web.test", merchantUrl: "https://merchant.test", adminUrl: "https://admin.test" },
		findType: findTypeWithTestTypes,
	});
	return { delivery, store, push, sms };
}

function outcome(store: InMemoryNotificationStore): readonly (string | null)[] {
	const [row] = store.deliveries;
	return [row?.status ?? null, row?.reasonNow ?? null, row?.lastError ?? null];
}

const PUSH_SIGN_IN: Setup = { typeKey: "security.new-sign-in", payload: SIGN_IN_PAYLOAD, channel: "PUSH" };
const SMS_CODE: Setup = { typeKey: "security.phone-code", payload: CODE_PAYLOAD, channel: "SMS" };

describe("ChannelDelivery push", () => {
	it("sends the push to the device with its content, link and unread badge, then marks it sent", async () => {
		const { delivery, store, push } = fixture(PUSH_SIGN_IN);
		store.inApps.push({
			id: "in-app-1",
			notificationId: NOTIFICATION_ID,
			userId: USER_ID,
			tenantId: null,
			surface: "CUSTOMER",
			typeKey: "security.new-sign-in",
			category: "SECURITY",
			groupKey: null,
			rendering: { title: "t", body: "b", link: null, icon: null },
			richBody: null,
			senderName: null,
			senderLogoUrl: null,
			attachment: null,
			broadcastId: null,
			groupCount: 1,
			readAt: null,
			createdAt: NOW,
			title: "t",
			body: "b",
		});

		await delivery.deliver("PUSH", DELIVERY_ID);

		expect(push.sent).toEqual([
			{
				deliveryId: DELIVERY_ID,
				deviceId: DEVICE_ID,
				platform: "ANDROID",
				token: "token-1",
				installationId: null,
				title: "New sign-in",
				body: "Signed in from Chrome on macOS. Not you? Secure your account.",
				category: "SECURITY",
				occurredAt: NOW,
				data: { deliveryId: DELIVERY_ID, notificationId: NOTIFICATION_ID, link: "/settings/security" },
				imageUrl: null,
				collapseKey: null,
				badge: 1,
			},
		]);
		expect(outcome(store)).toEqual(["SENT", null, null]);
	});

	it("never shows a sensitive push's content, and scrubs its payload once delivered", async () => {
		const { delivery, store, push } = fixture({
			typeKey: SECRET_PUSH_NOTIFICATION.key,
			payload: { word: "swordfish" },
			channel: "PUSH",
			notification: {
				attachment: {
					stored: { name: "a.png", mimeType: "image/png", sizeBytes: 1, width: 1, height: 1, path: "a.png", previewPath: "a-small.png" },
					links: { name: "a.png", mimeType: "image/png", sizeBytes: 1, width: 1, height: 1, url: "https://cdn.test/a.png", previewUrl: "https://cdn.test/a-small.png" },
				},
			},
		});

		await delivery.deliver("PUSH", DELIVERY_ID);

		expect(push.sent.map((message) => [message.title, message.body, message.imageUrl, message.collapseKey, message.data])).toEqual([
			["Starter", "You have a new security message.", null, "secrets", { deliveryId: DELIVERY_ID, notificationId: NOTIFICATION_ID }],
		]);
		expect(store.scrubbed).toEqual([NOTIFICATION_ID]);
	});

	it("shows a picture's smaller copy, or none when it has no smaller copy", async () => {
		const attachment = (previewUrl: string | null): Partial<StoredNotification> => ({
			attachment: {
				stored: { name: "a.png", mimeType: "image/png", sizeBytes: 1, width: 1, height: 1, path: "a.png", previewPath: null },
				links: { name: "a.png", mimeType: "image/png", sizeBytes: 1, width: 1, height: 1, url: "https://cdn.test/a.png", previewUrl },
			},
		});
		const withPreview = fixture({ ...PUSH_SIGN_IN, notification: attachment("https://cdn.test/a-small.png") });
		await withPreview.delivery.deliver("PUSH", DELIVERY_ID);
		const withoutPreview = fixture({ ...PUSH_SIGN_IN, notification: attachment(null) });
		await withoutPreview.delivery.deliver("PUSH", DELIVERY_ID);

		expect([...withPreview.push.sent, ...withoutPreview.push.sent].map((message) => message.imageUrl)).toEqual(["https://cdn.test/a-small.png", null]);
	});

	it("sends no badge for a notification addressed to no user, in the notification's own locale", async () => {
		const { delivery, push } = fixture({ ...PUSH_SIGN_IN, notification: { recipientUserId: null }, profile: null });

		await delivery.deliver("PUSH", DELIVERY_ID);

		expect(push.sent.map((message) => message.badge)).toEqual([null]);
	});

	it.each([
		["the device was removed", { ...PUSH_SIGN_IN, device: "revoked" }, "The device was removed"],
		["the delivery names no device", { ...PUSH_SIGN_IN, device: "none" }, "The device was removed"],
		["the type renders no push", { typeKey: "security.phone-code", payload: CODE_PAYLOAD, channel: "PUSH" }, "Push cannot be rendered or decrypted"],
		["push is not configured", { ...PUSH_SIGN_IN, cipher: false }, "Push cannot be rendered or decrypted"],
		["the notification is gone", { ...PUSH_SIGN_IN, notification: null }, "The notification or its type no longer exists"],
		["its type is gone", { ...PUSH_SIGN_IN, typeKey: "test.retired" }, "The notification or its type no longer exists"],
	] satisfies [string, Setup, string][])("fails the delivery without sending when %s", async (_label: string, setup: Setup, reason: string) => {
		const { delivery, store, push } = fixture(setup);

		await delivery.deliver("PUSH", DELIVERY_ID);

		expect(push.sent).toEqual([]);
		expect(outcome(store)).toEqual(["FAILED", null, reason]);
	});

	it("revokes the device when the provider says the token is dead", async () => {
		const { delivery, store } = fixture({ ...PUSH_SIGN_IN, sent: { kind: "invalid-destination", error: "UNREGISTERED" } });

		await delivery.deliver("PUSH", DELIVERY_ID);

		expect(outcome(store)).toEqual(["FAILED", "no-device", "UNREGISTERED"]);
		expect(store.devices.get(DEVICE_ID)?.revokedReason).toBe("invalid-token");
	});
});

describe("ChannelDelivery SMS", () => {
	it("texts the verified phone, and scrubs the one-time code once sent", async () => {
		const { delivery, store, sms } = fixture(SMS_CODE);

		await delivery.deliver("SMS", DELIVERY_ID);

		expect(sms.sent).toEqual([{ deliveryId: DELIVERY_ID, to: PHONE, text: "Starter: your code is 482913. It expires in 10 minutes. Never share it." }]);
		expect(outcome(store)).toEqual(["SENT", null, null]);
		expect(store.scrubbed).toEqual([NOTIFICATION_ID]);
	});

	it("texts a bare number with no account", async () => {
		const { delivery, sms } = fixture({ ...SMS_CODE, notification: { recipientUserId: null, contactAddress: "+60111111111" }, profile: null });

		await delivery.deliver("SMS", DELIVERY_ID);

		expect(sms.sent.map((message) => message.to)).toEqual(["+60111111111"]);
	});

	it.each([
		["the phone is no longer verified", { ...SMS_CODE, profile: { ...PROFILE, phoneVerified: false } }, "The recipient has no verified phone number any more"],
		["the person has no profile", { ...SMS_CODE, profile: null }, "The recipient has no verified phone number any more"],
		["the type renders no SMS", { typeKey: "security.new-sign-in", payload: SIGN_IN_PAYLOAD, channel: "SMS" }, "The type renders no SMS"],
	] satisfies [string, Setup, string][])("fails the delivery without sending when %s", async (_label: string, setup: Setup, reason: string) => {
		const { delivery, store, sms } = fixture(setup);

		await delivery.deliver("SMS", DELIVERY_ID);

		expect(sms.sent).toEqual([]);
		expect(outcome(store)).toEqual(["FAILED", null, reason]);
	});

	it("suppresses the destination of an invalid number, and marks a disabled provider's delivery suppressed", async () => {
		const invalid = fixture({ ...SMS_CODE, sent: { kind: "invalid-destination", error: "not a mobile number" } });
		await invalid.delivery.deliver("SMS", DELIVERY_ID);
		expect(outcome(invalid.store)).toEqual(["FAILED", "suppressed-destination", "not a mobile number"]);

		const disabled = fixture({ ...SMS_CODE, sent: { kind: "disabled" } });
		await disabled.delivery.deliver("SMS", DELIVERY_ID);
		expect(outcome(disabled.store)).toEqual(["SUPPRESSED", "provider-disabled", null]);
	});
});

describe("ChannelDelivery retries", () => {
	it("re-queues a retryable failure and throws so the queue backs off", async () => {
		const { delivery, store } = fixture({ ...PUSH_SIGN_IN, sent: { kind: "failed", retryable: true, error: "503" } });

		await expect(delivery.deliver("PUSH", DELIVERY_ID)).rejects.toBeInstanceOf(RetryableChannelFailure);

		expect(outcome(store)).toEqual(["QUEUED", null, "503"]);
	});

	it("fails for good after the last attempt, and at once when the failure is not retryable", async () => {
		const exhausted = fixture({ ...PUSH_SIGN_IN, attempts: CHANNEL_DELIVERY_MAX_ATTEMPTS - 1, sent: { kind: "failed", retryable: true, error: "503" } });
		await exhausted.delivery.deliver("PUSH", DELIVERY_ID);
		expect(outcome(exhausted.store)).toEqual(["FAILED", null, "503"]);

		const fatal = fixture({ ...PUSH_SIGN_IN, sent: { kind: "failed", retryable: false, error: "400" } });
		await fatal.delivery.deliver("PUSH", DELIVERY_ID);
		expect(outcome(fatal.store)).toEqual(["FAILED", null, "400"]);
	});

	it("does nothing for a delivery that is gone, on another channel, or no longer queued", async () => {
		const sent = fixture({ ...PUSH_SIGN_IN, status: "SENT" });
		await sent.delivery.deliver("PUSH", DELIVERY_ID);
		expect(sent.push.sent).toEqual([]);

		const other = fixture(PUSH_SIGN_IN);
		await other.delivery.deliver("SMS", DELIVERY_ID);
		await other.delivery.deliver("PUSH", "0193f2c4-0000-7000-8000-0000000000ff");
		expect(other.sms.sent).toEqual([]);
		expect(outcome(other.store)).toEqual(["QUEUED", null, null]);
	});
});
