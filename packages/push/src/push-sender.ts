import type { ChannelSendResult } from "@kit/core";

import type { PushPlatform } from "./contracts";

export type { PushPlatform } from "./contracts";

/** Where one device is reached: its push token and, on Android, its Firebase Installation ID when the app reported one. */
export interface PushAddress {
	readonly token: string;
	/** FCM sends by it when known, and by `token` otherwise (or when FCM does not know the ID). */
	readonly installationId: string | null;
}

/** One visible notification to one device. */
export interface PushMessage extends PushAddress {
	/** The product's id for this delivery: logged, and the reference a local preview is filed under. */
	readonly deliveryId: string;
	readonly deviceId: string;
	readonly platform: PushPlatform;
	readonly title: string;
	/** One line or several (`\n`): an expanded notification shows them all. */
	readonly body: string;
	/**
	 * The kind of message, as the product names it: sent to the app in the data (`category`), the iOS thread it is
	 * grouped in, and — through the FCM sender's channel option — the Android channel it is posted on.
	 */
	readonly category: string;
	/** When it happened (epoch ms): the time the phone shows on it. */
	readonly occurredAt: number;
	/** The app path opened on tap, and the ids the app reports back. */
	readonly data: Readonly<Record<string, string>>;
	/** Messages re-sent under one key replace each other on the device. */
	readonly collapseKey: string | null;
	readonly badge: number | null;
	/** A picture to show in the notification; null when it has none. */
	readonly imageUrl: string | null;
}

/** A data-only push: it clears a notification read elsewhere from the tray and updates the badge. */
export interface SilentSyncMessage extends PushAddress {
	readonly platform: PushPlatform;
	readonly deviceId: string;
	readonly badge: number;
}

/**
 * Sends to one platform (FCM for Android, APNs for iOS).
 *
 * **How to use:** implemented by `FcmPushSender` (`@kit/fcm`) and `ApnsPushSender` (`@kit/apns`); composed by
 * {@link NativePushSender}.
 * **Where to use:** platform kits.
 * **Design:** ISP — the two calls a platform must offer, nothing about routing.
 */
export interface PlatformPushSender {
	send(message: PushMessage): Promise<ChannelSendResult>;
	sendSilentSync(message: SilentSyncMessage): Promise<ChannelSendResult>;
}

/**
 * Sends pushes through one provider and answers a `ChannelSendResult`; it never rejects for a provider failure.
 *
 * **How to use:** bind one of {@link NativePushSender}, `MailpitPushSender` or {@link DisabledPushSender}; call
 * `send` / `sendSilentSync`.
 * **Where to use:** the product's push delivery step.
 * **Design:** DIP — products depend on this port; LSP — every sender answers the same outcomes; OCP — a new provider
 * is a new subclass.
 */
export abstract class PushSender implements PlatformPushSender {
	/** The provider's name, for logs and the delivery record. */
	public abstract readonly provider: string;
	/** Whether a send reaches a real device (false for a preview or a disabled channel). */
	public abstract readonly live: boolean;

	/**
	 * Sends a visible notification.
	 *
	 * **How to use:** `const outcome = await sender.send(message);`.
	 * **Where to use:** the product's push delivery step.
	 * **Design:** Template — each provider implements it.
	 */
	public abstract send(message: PushMessage): Promise<ChannelSendResult>;

	/**
	 * Sends a data-only sync push.
	 *
	 * **How to use:** `await sender.sendSilentSync({ platform, token, installationId, deviceId, badge })`.
	 * **Where to use:** after a notification was read on another device.
	 * **Design:** Template — each provider implements it.
	 */
	public abstract sendSilentSync(message: SilentSyncMessage): Promise<ChannelSendResult>;
}

/** The answer of a switched-off channel or platform. */
const DISABLED: ChannelSendResult = { kind: "disabled" };

/**
 * The push channel switched off: every send answers `disabled`, never a fake send.
 *
 * **How to use:** `new DisabledPushSender()`.
 * **Where to use:** a deployment without push credentials (the product records the message as suppressed).
 * **Design:** Null Object — callers never branch on "is push configured?".
 */
export class DisabledPushSender extends PushSender {
	public readonly provider: string = "none";
	public readonly live: boolean = false;

	/**
	 * Answers `disabled`.
	 *
	 * **How to use:** through the port.
	 * **Where to use:** through the port.
	 * **Design:** Null Object — no effect.
	 */
	public send(): Promise<ChannelSendResult> {
		return Promise.resolve(DISABLED);
	}

	/**
	 * Answers `disabled`.
	 *
	 * **How to use:** through the port.
	 * **Where to use:** through the port.
	 * **Design:** Null Object — no effect.
	 */
	public sendSilentSync(): Promise<ChannelSendResult> {
		return Promise.resolve(DISABLED);
	}
}

/**
 * Native push: Android through FCM, iOS through APNs. A platform without credentials answers `disabled`.
 *
 * **How to use:** `new NativePushSender(fcmSender, apnsSender)` (either may be null).
 * **Where to use:** deployed environments.
 * **Design:** Composite / Strategy — routes by platform to the platform senders it is given (DIP); OCP — a platform
 * is added by giving another sender, not by editing the callers.
 */
export class NativePushSender extends PushSender {
	public readonly provider: string = "native";
	public readonly live: boolean = true;

	/**
	 * Keeps the platform senders.
	 *
	 * **How to use:** `new NativePushSender(new FcmPushSender(fcm), new ApnsPushSender(apns, bundleId))`.
	 * **Where to use:** where the product binds its push sender.
	 * **Design:** DIP — both are injected; null switches a platform off.
	 */
	public constructor(
		private readonly _android: PlatformPushSender | null,
		private readonly _ios: PlatformPushSender | null,
	) {
		super();
	}

	/**
	 * Sends through the device's platform.
	 *
	 * **How to use:** through the port.
	 * **Where to use:** through the port.
	 * **Design:** SRP — routing only.
	 */
	public send(message: PushMessage): Promise<ChannelSendResult> {
		const platform = this.platformOf(message.platform);
		return platform === null ? Promise.resolve(DISABLED) : platform.send(message);
	}

	/**
	 * Sends a sync push through the device's platform.
	 *
	 * **How to use:** through the port.
	 * **Where to use:** through the port.
	 * **Design:** SRP — routing only.
	 */
	public sendSilentSync(message: SilentSyncMessage): Promise<ChannelSendResult> {
		const platform = this.platformOf(message.platform);
		return platform === null ? Promise.resolve(DISABLED) : platform.sendSilentSync(message);
	}

	/**
	 * The sender of a platform, or null when it is switched off.
	 *
	 * **Design:** SRP — the one routing rule.
	 */
	private platformOf(platform: PushPlatform): PlatformPushSender | null {
		return platform === "ANDROID" ? this._android : this._ios;
	}
}
