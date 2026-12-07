// @kit/sms — the provider-neutral SMS layer: the sender port, a switched-off sender and a local preview sender.
// Providers are kits of their own (`@kit/twilio`).

export type { ChannelSendResult } from "@kit/core";
export { MAILPIT_SMS_DOMAIN, MailpitSmsSender } from "./mailpit-sms.sender";
export { DisabledSmsSender, SmsSender, type SmsMessage } from "./sms-sender";
