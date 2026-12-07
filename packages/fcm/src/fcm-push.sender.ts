import type { ChannelSendResult } from "@kit/core";
import type { VendorCallError } from "@kit/effect";
import type { PlatformPushSender, PushAddress, PushMessage, SilentSyncMessage } from "@kit/push";
import { Effect } from "effect";
import type { HttpClient } from "effect/http";

import type { FcmClient } from "./fcm-client";
import type { FcmMessage, FcmSent } from "./fcm-schemas";

/** HTTP 404: FCM's UNREGISTERED — the app instance is gone (uninstalled, token rotated) or the ID is unknown. */
const HTTP_NOT_FOUND = 404;
/** HTTP 400: FCM's INVALID_ARGUMENT — most often a malformed or foreign token. */
const HTTP_BAD_REQUEST = 400;

/** Who one FCM message goes to: an install by its Firebase Installation ID, or a device by its token. */
export type FcmTarget = { readonly fid: string } | { readonly token: string };

/** How the sender posts to Android. */
export interface FcmPushSenderOptions {
	/** The Android notification channel of a kind of message (the app creates the channels); null posts to the default one. */
	readonly androidChannelIdOf?: (category: string) => string | null;
}

/**
 * Who an FCM message goes to first: the install (its Firebase Installation ID) when the app reported one, else the
 * token.
 *
 * **How to use:** `fcmTargetOf({ token, installationId })`.
 * **Where to use:** addressing an FCM message.
 * **Design:** SRP — one addressing rule, pure.
 */
export function fcmTargetOf(address: PushAddress): FcmTarget {
	return address.installationId === null ? { token: address.token } : { fid: address.installationId };
}

/**
 * FCM's error name in a refusal body (`errorCode` of its FcmError detail, else the gRPC `status`), when the body still
 * holds one.
 *
 * **Design:** SRP — one extraction; fresh patterns per call.
 */
function fcmErrorNameOf(reason: string): string | null {
	return /"errorCode"\s*:\s*"(?<name>[A-Z_]+)"/u.exec(reason)?.groups?.name ?? /"status"\s*:\s*"(?<name>[A-Z_]+)"/u.exec(reason)?.groups?.name ?? null;
}

/**
 * A failed send as a channel outcome, by FCM's documented HTTP statuses: 404 (UNREGISTERED) and 400 (INVALID_ARGUMENT)
 * mean the address will never work; a 429 (QUOTA_EXCEEDED), a 5xx (UNAVAILABLE, INTERNAL), a timeout or a lost
 * connection may pass on a retry; any other refusal (an auth or sender mismatch) and an unreadable answer will not.
 *
 * **How to use:** `fcmSendOutcomeOf(error)`.
 * **Where to use:** {@link FcmPushSender}; a product sending through `FcmApi` itself.
 * **Design:** SRP — classification only; judged by status, so a body cut short cannot change the verdict.
 */
export function fcmSendOutcomeOf(error: VendorCallError): ChannelSendResult {
	switch (error._tag) {
		case "VendorRejectedError": {
			const name = fcmErrorNameOf(error.reason) ?? `HTTP ${String(error.status)}`;
			return error.status === HTTP_NOT_FOUND || error.status === HTTP_BAD_REQUEST
				? { kind: "invalid-destination", error: name }
				: { kind: "failed", retryable: false, error: name };
		}
		case "VendorRateLimitedError":
			return { kind: "failed", retryable: true, error: "QUOTA_EXCEEDED" };
		case "VendorServerError":
			return { kind: "failed", retryable: true, error: `HTTP ${String(error.status)}` };
		case "VendorResponseInvalidError":
			return { kind: "failed", retryable: false, error: `FCM's answer could not be read (${error.reason})` };
		default:
			return { kind: "failed", retryable: true, error: error._tag };
	}
}

/**
 * Android push through FCM HTTP v1: a notification on the kind's channel with the time it happened, its badge and its
 * tap data; and data-only sync pushes. An install is addressed by its Installation ID first; when FCM does not know
 * the ID (404), the same message goes to the device's token, so an ID alone never marks a working device as gone.
 *
 * **How to use:** `new FcmPushSender(new FcmClient({ serviceAccountJson, retry: { attempts: 0 } }), { androidChannelIdOf })`,
 * given to `@kit/push`'s `NativePushSender` as its Android sender.
 * **Where to use:** deployed environments with an FCM service account.
 * **Design:** Adapter — `@kit/push`'s `PlatformPushSender` over {@link FcmClient} (DIP); it never rejects.
 */
export class FcmPushSender implements PlatformPushSender {
	/**
	 * Keeps the client and the channel mapping.
	 *
	 * **How to use:** `new FcmPushSender(client, options)`.
	 * **Where to use:** where the product binds its native push sender.
	 * **Design:** DIP — the client is injected; OCP — the channel mapping is an option.
	 */
	public constructor(
		private readonly _client: FcmClient,
		private readonly _options: FcmPushSenderOptions = {},
	) {}

	/**
	 * Sends a visible notification.
	 *
	 * **How to use:** through `NativePushSender`.
	 * **Where to use:** through the port.
	 * **Design:** SRP — maps the message, delegates addressing and the outcome.
	 */
	public send(message: PushMessage): Promise<ChannelSendResult> {
		const channelId = this._options.androidChannelIdOf?.(message.category) ?? null;
		const content: FcmMessage = {
			notification: { title: message.title, body: message.body, ...(message.imageUrl === null ? {} : { image: message.imageUrl }) },
			// The picture's address too: with the app open, the app posts the notification itself.
			data: { ...message.data, category: message.category, ...(message.imageUrl === null ? {} : { imageUrl: message.imageUrl }) },
			android: {
				priority: "HIGH",
				...(message.collapseKey === null ? {} : { collapse_key: message.collapseKey }),
				notification: {
					...(channelId === null ? {} : { channel_id: channelId }),
					event_time: new Date(message.occurredAt).toISOString(),
					...(message.badge === null ? {} : { notification_count: message.badge }),
				},
			},
		};
		return this.deliver(message, content);
	}

	/**
	 * Sends a data-only sync push (`kind: "sync"` and the badge), at normal priority.
	 *
	 * **How to use:** through `NativePushSender`.
	 * **Where to use:** through the port.
	 * **Design:** SRP — maps the message, delegates addressing and the outcome.
	 */
	public sendSilentSync(message: SilentSyncMessage): Promise<ChannelSendResult> {
		return this.deliver(message, { data: { kind: "sync", badge: String(message.badge) }, android: { priority: "NORMAL" } });
	}

	/**
	 * Sends the content to the address (Installation ID first, token on a 404 for the ID) and answers its outcome.
	 *
	 * **Design:** SRP — addressing and outcome, shared by both sends (DRY).
	 */
	private deliver(address: PushAddress, content: FcmMessage): Promise<ChannelSendResult> {
		const first = fcmTargetOf(address);
		return this._client.run((api) =>
			api.send({ ...content, ...first }).pipe(
				Effect.catch((error: VendorCallError): Effect.Effect<FcmSent, VendorCallError, HttpClient.HttpClient> => {
					const unknownInstallation = "fid" in first && error._tag === "VendorRejectedError" && error.status === HTTP_NOT_FOUND;
					return unknownInstallation ? api.send({ ...content, token: address.token }) : Effect.fail(error);
				}),
				Effect.match({ onSuccess: (sent: FcmSent): ChannelSendResult => ({ kind: "sent", providerMessageId: sent.name }), onFailure: fcmSendOutcomeOf }),
			),
		);
	}
}
