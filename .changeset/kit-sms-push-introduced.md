---
"@kit/sms": minor
"@kit/push": minor
"@kit/twilio": minor
"@kit/fcm": minor
"@kit/apns": minor
"@kit/core": minor
"@kit/email": minor
---

Introduce the SMS and push kits.

- `@kit/core`: the `ChannelSendResult` outcome every channel sender answers (`sent`, `invalid-destination`, `failed` with `retryable`, `disabled`).
- `@kit/sms`: the `SmsSender` port, `DisabledSmsSender`, and `MailpitSmsSender` (a local preview over `@kit/email`'s transport, its HTML escaped).
- `@kit/push`: the `PushSender` port and message model, `NativePushSender` (routes Android and iOS to their platform senders), `DisabledPushSender`, `MailpitPushSender`, and the `PushTokenCipher` port.
- `@kit/twilio`: Twilio Messaging in Effect with a Promise façade — messages (send, read, list, redact, cancel, delete) and media, Messaging Services and their sender pools, Lookup — plus `TwilioSmsSender`, the callback verifier and schemas, and the opt-out keywords.
- `@kit/fcm`: FCM HTTP v1 in Effect — service-account access tokens (RS256 JWT, cached), the send operation with every documented field — and `FcmPushSender` (installation ID first, token on a 404). No Firebase Admin SDK.
- `@kit/apns`: APNs over HTTP/2 with ES256 token auth, every push type and header, and `ApnsPushSender`.
- `@kit/email`: `escapeHtml`, the one escaping rule its templates and the preview senders share.
