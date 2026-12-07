# `@kit/fcm`

Firebase Cloud Messaging HTTP v1 in Effect, with a Promise façade and an Android `PlatformPushSender` for
[`@kit/push`](../push/README.md). Built from the public FCM v1 reference
(https://firebase.google.com/docs/reference/fcm/rest/v1/projects.messages and its `ErrorCode` page, read 2026-12-04);
no test calls Google (decision E8). No Firebase Admin SDK.

|                         |                                                                                       |
| ----------------------- | ------------------------------------------------------------------------------------- |
| **Runtime**             | Node (server only: `node:crypto` signs the service-account JWT)                       |
| **Licence**             | MIT. `"private": true` until the first publish (decision P4)                          |
| **Dependencies**        | `@kit/core`, `@kit/effect`, `@kit/push`; peers `effect`, `@effect/platform-node`, `zod` |
| **Forbidden consumers** | Browser bundles                                                                       |

## Use

```ts
const fcm = new FcmClient({ serviceAccountJson, retry: { attempts: 0 } }); // a malformed key file throws here
const android = new FcmPushSender(fcm, { androidChannelIdOf: (category) => channels[category] ?? null });
await fcm.run((api) => api.send({ topic: "news", notification: { title, body } }));
```

## How it works

| Piece | What it does |
| --- | --- |
| `GoogleAccessTokens` | Signs an RS256 JWT with the service account's key, exchanges it at `oauth2.googleapis.com/token`, reuses the token until 5 minutes before it expires |
| `FcmApi.send(message, validateOnly?)` | `POST /v1/projects/{project}/messages:send` — the v1 API's one operation, with every documented field (`token`, `fid`, `topic`, `condition`; `android`, `apns`, `webpush`, `fcm_options`) |
| `FcmPushSender` | Notification with channel, event time, badge, picture and data; data-only sync pushes. Addresses the Installation ID first and the token when FCM answers 404 for the ID |

## Outcomes (by FCM's documented HTTP status)

| FCM answers | Outcome |
| --- | --- |
| 200 | `sent` with the message name |
| 404 UNREGISTERED, 400 INVALID_ARGUMENT | `invalid-destination` (FCM's error name) |
| 401, 403 (auth, SENDER_ID_MISMATCH) and other 4xx | `failed`, not retryable |
| 429 QUOTA_EXCEEDED, 5xx, timeout, lost connection | `failed`, retryable |

## Tests

Unit tests in `__tests__/`, 100% on all four coverage metrics (R11). The JWT is signed with a generated key and its
signature verified.
