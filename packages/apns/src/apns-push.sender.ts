import type { ChannelSendResult } from "@kit/core";
import type { PlatformPushSender, PushMessage, SilentSyncMessage } from "@kit/push";

import type { ApnsAnswer, ApnsClient, ApnsPayload, ApnsPushOptions } from "./apns-client";

/** `apns-priority` 10: deliver now (alerts). */
const APNS_PRIORITY_IMMEDIATE = 10;
/** `apns-priority` 5: deliver when the device's power allows (background pushes must use it). */
const APNS_PRIORITY_POWER_AWARE = 5;
const HTTP_OK = 200;
/** HTTP 410: the device token is no longer active for the topic. */
const HTTP_GONE = 410;
const HTTP_TOO_MANY_REQUESTS = 429;
const HTTP_SERVER_ERROR_START = 500;
/** What a send answers when APNs gave no `apns-id` (it always does in practice). */
const NO_APNS_ID = "apns";
/** APNs reasons meaning the token will never work again. */
export const APNS_INVALID_TOKEN_REASONS: readonly string[] = ["BadDeviceToken", "Unregistered", "DeviceTokenNotForTopic"];

/**
 * The APNs payload of one notification: the alert, a thread per kind of message, the badge, a picture flag and the
 * tap data.
 *
 * **How to use:** `apnsPayloadOf(message)`.
 * **Where to use:** {@link ApnsPushSender}; previews of what a device receives.
 * **Design:** SRP — one mapping, pure.
 */
export function apnsPayloadOf(message: PushMessage): ApnsPayload {
	return {
		aps: {
			alert: { title: message.title, body: message.body },
			sound: "default",
			// One thread per kind of message in Notification Centre.
			"thread-id": message.category.toLowerCase(),
			...(message.badge === null ? {} : { badge: message.badge }),
			// iOS shows a picture only through a Notification Service Extension, which downloads `imageUrl`.
			...(message.imageUrl === null ? {} : { "mutable-content": 1 }),
		},
		...message.data,
		...(message.imageUrl === null ? {} : { imageUrl: message.imageUrl }),
	};
}

/**
 * APNs' answer as a channel outcome: 410 or a dead-token reason means the token will never work; a 429, a 5xx or a
 * broken stream may pass on a retry; any other refusal will not.
 *
 * **How to use:** `apnsOutcomeOf(await client.push(…))`.
 * **Where to use:** {@link ApnsPushSender}; a product pushing through `ApnsClient` itself.
 * **Design:** SRP — classification only.
 */
export function apnsOutcomeOf(answer: ApnsAnswer): ChannelSendResult {
	if (answer.kind === "unreachable") {
		return { kind: "failed", retryable: true, error: answer.error };
	}
	if (answer.status === HTTP_OK) {
		return { kind: "sent", providerMessageId: answer.apnsId ?? NO_APNS_ID };
	}
	const why = answer.reason ?? `HTTP ${String(answer.status)}`;
	if (answer.status === HTTP_GONE || APNS_INVALID_TOKEN_REASONS.includes(why)) {
		return { kind: "invalid-destination", error: why };
	}
	return { kind: "failed", retryable: answer.status === HTTP_TOO_MANY_REQUESTS || answer.status >= HTTP_SERVER_ERROR_START, error: why };
}

/**
 * iOS push through APNs: alerts at priority 10 (with a collapse id when the message has one) and background sync
 * pushes at priority 5.
 *
 * **How to use:** `new ApnsPushSender(new ApnsClient(settings), "com.acme.app")`, given to `@kit/push`'s
 * `NativePushSender` as its iOS sender.
 * **Where to use:** deployed environments with an APNs key.
 * **Design:** Adapter — `@kit/push`'s `PlatformPushSender` over {@link ApnsClient} (DIP); it never rejects.
 */
export class ApnsPushSender implements PlatformPushSender {
	/**
	 * Keeps the client and the app's bundle ID (the topic).
	 *
	 * **How to use:** `new ApnsPushSender(client, bundleId)`.
	 * **Where to use:** where the product binds its native push sender.
	 * **Design:** DIP — the client is injected.
	 */
	public constructor(
		private readonly _client: ApnsClient,
		private readonly _bundleId: string,
	) {}

	/**
	 * Sends a visible notification.
	 *
	 * **How to use:** through `NativePushSender`.
	 * **Where to use:** through the port.
	 * **Design:** SRP — maps the message and the answer.
	 */
	public async send(message: PushMessage): Promise<ChannelSendResult> {
		const options: ApnsPushOptions = {
			topic: this._bundleId,
			pushType: "alert",
			priority: APNS_PRIORITY_IMMEDIATE,
			...(message.collapseKey === null ? {} : { collapseId: message.collapseKey }),
		};
		return apnsOutcomeOf(await this._client.push(message.token, options, apnsPayloadOf(message)));
	}

	/**
	 * Sends a background push that updates the badge.
	 *
	 * **How to use:** through `NativePushSender`.
	 * **Where to use:** through the port.
	 * **Design:** SRP — maps the message and the answer.
	 */
	public async sendSilentSync(message: SilentSyncMessage): Promise<ChannelSendResult> {
		return apnsOutcomeOf(
			await this._client.push(
				message.token,
				{ topic: this._bundleId, pushType: "background", priority: APNS_PRIORITY_POWER_AWARE },
				{ aps: { "content-available": 1, badge: message.badge } },
			),
		);
	}
}
