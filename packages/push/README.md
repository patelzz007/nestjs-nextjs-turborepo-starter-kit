# `@kit/push`

The provider-neutral push layer: the `PushSender` port and message model, native routing by platform, a switched-off
sender, a local preview sender and the token cipher port. Platforms are kits of their own
([`@kit/fcm`](../fcm/README.md) for Android, [`@kit/apns`](../apns/README.md) for iOS).

|                         |                                                              |
| ----------------------- | ------------------------------------------------------------ |
| **Runtime**             | Any (no Node APIs)                                           |
| **Licence**             | MIT. `"private": true` until the first publish (decision P4) |
| **Dependencies**        | `@kit/core` (`ChannelSendResult`), `@kit/email` (the preview's transport) |
| **Forbidden consumers** | None                                                         |

## Use

```ts
const push: PushSender = new NativePushSender(
	new FcmPushSender(new FcmClient({ serviceAccountJson }), { androidChannelIdOf }), // or null: Android off
	new ApnsPushSender(new ApnsClient(apnsSettings), "com.acme.app"), // or null: iOS off
);
const outcome = await push.send(message); // routes by message.platform
await push.sendSilentSync({ platform, token, installationId, deviceId, badge: 0 });
```

| Export | What it is |
| --- | --- |
| `PushSender` | The port: `provider`, `live`, `send`, `sendSilentSync`; never rejects for a provider failure |
| `NativePushSender` | Routes Android and iOS to their `PlatformPushSender`; a platform given as null answers `disabled` |
| `DisabledPushSender` | The channel switched off (Null Object) |
| `MailpitPushSender` | Development: each notification lands in a local inbox as an escaped email to `<device id>@push.localhost` |
| `PlatformPushSender` | What a platform kit implements (`FcmPushSender`, `ApnsPushSender`) |
| `PushTokenCipher` | Port: device tokens encrypted at rest, bound to their device; the product implements it over its keys |
| `PushMessage`, `SilentSyncMessage`, `PushAddress`, `PushPlatform` | The message model; `category` is the product's kind of message (iOS thread, Android channel through the FCM option, sent in the data) |

## Tests

Unit tests in `__tests__/`, 100% on all four coverage metrics (R11).
