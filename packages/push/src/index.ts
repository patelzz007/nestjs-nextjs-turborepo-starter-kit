// @kit/push — the provider-neutral push layer: the sender port and message model, native routing by platform, a
// switched-off sender, a local preview sender and the token cipher port. Platforms are kits of their own
// (`@kit/fcm`, `@kit/apns`).

export type { ChannelSendResult } from "@kit/core";
export { MAILPIT_PUSH_DOMAIN, MAILPIT_SILENT_SYNC_ID, MailpitPushSender } from "./mailpit-push.sender";
export {
	DisabledPushSender,
	NativePushSender,
	PushSender,
	type PlatformPushSender,
	type PushAddress,
	type PushMessage,
	type PushPlatform,
	type SilentSyncMessage,
} from "./push-sender";
export type { PushTokenCipher } from "./push-token-cipher";
