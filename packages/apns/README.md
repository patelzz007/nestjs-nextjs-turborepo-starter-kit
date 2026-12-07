# `@kit/apns`

Apple Push Notification service over HTTP/2 with token auth, and an iOS `PlatformPushSender` for
[`@kit/push`](../push/README.md). Built from Apple's public documentation ("Sending notification requests to APNs",
read 2026-12-04); tests run against a local HTTP/2 server (decision E8).

|                         |                                                              |
| ----------------------- | ------------------------------------------------------------ |
| **Runtime**             | Node (server only: `node:http2`, `node:crypto`)              |
| **Licence**             | MIT. `"private": true` until the first publish (decision P4) |
| **Dependencies**        | `@kit/core`, `@kit/push`; peer `zod`                         |
| **Forbidden consumers** | Browser bundles                                              |

## Why not Effect

APNs accepts HTTP/2 only. The kit keeps one long-lived `node:http2` session per client (APNs asks providers to reuse
connections) instead of the Effect HTTP client, which does not guarantee HTTP/2. It still answers instead of
rejecting: a broken stream is an `unreachable` answer.

## Use

```ts
const apns = new ApnsClient({ keyId, teamId, privateKey, environment: "production" }); // `\n` in the key is fine
const ios = new ApnsPushSender(apns, "com.acme.app");
await apns.push(token, { topic: "com.acme.app.push-type.liveactivity", pushType: "liveactivity", priority: 10 }, payload);
apns.close(); // on shutdown
```

| Export | What it is |
| --- | --- |
| `ApnsClient` | `push(token, options, payload)` with every push type (`alert`, `background`, `voip`, `liveactivity`, `location`, `complication`, `fileprovider`, `mdm`, `pushtotalk`, `widgets`, `controls`) and header (`apns-priority`, `-collapse-id`, `-expiration`, `-id`); ES256 provider token renewed every 50 minutes; session re-opened after it closes or fails |
| `ApnsPushSender` | Alerts at priority 10 (collapse id from the message), background sync at priority 5 |
| `apnsPayloadOf` | The alert, a thread per kind of message, the badge, `mutable-content` for a picture, the tap data |
| `apnsOutcomeOf` | 410 or BadDeviceToken / Unregistered / DeviceTokenNotForTopic → `invalid-destination`; 429, 5xx, broken stream → retryable; else not |

Out of scope on purpose: broadcast channels (iOS 18 Live Activity broadcast push) and certificate auth.

## Tests

Unit tests in `__tests__/`, 100% on all four coverage metrics (R11), against a local HTTP/2 server; the provider token's
ES256 signature is verified with the generated key's public half.
