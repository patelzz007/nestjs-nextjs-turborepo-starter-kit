import type { PushMessage as KitPushMessage } from "@kit/push";
import type { NotificationCategory } from "@workspace/shared";

// The channel ports are `@kit/sms`'s and `@kit/push`'s; the application narrows a push's kind to its own categories.
export type { ChannelSendResult } from "@kit/core";
export type { PushSender, SilentSyncMessage } from "@kit/push";
export type { SmsMessage, SmsSender } from "@kit/sms";

/** One visible notification to one device, its kind one of the application's notification categories. */
export interface PushMessage extends KitPushMessage {
	/** The kind of message: the Android channel it is posted on, and the iOS thread it is grouped in. */
	readonly category: NotificationCategory;
}

export const PUSH_SENDER = Symbol("PUSH_SENDER");
export const SMS_SENDER = Symbol("SMS_SENDER");
