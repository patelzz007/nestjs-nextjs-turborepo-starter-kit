# `@kit/twilio`

Twilio Messaging in Effect, with a Promise façade, an `SmsSender` for [`@kit/sms`](../sms/README.md), and the callback
verifier and schemas. Built from Twilio's public API reference (https://www.twilio.com/docs/messaging/api and
https://www.twilio.com/docs/lookup/v2-api, read 2026-12-04); no test calls Twilio (decision E8: scripted HTTP only). No
Twilio SDK.

|                         |                                                                                               |
| ----------------------- | --------------------------------------------------------------------------------------------- |
| **Runtime**             | Node (server only)                                                                            |
| **Licence**             | MIT. `"private": true` until the first publish (decision P4)                                  |
| **Dependencies**        | `@kit/core`, `@kit/effect`, `@kit/signature`, `@kit/sms`; peers `effect`, `@effect/platform-node`, `zod` |
| **Forbidden consumers** | Browser bundles                                                                               |

## Use

```ts
// A message create is not idempotent at Twilio: a product that retries sends itself turns the kit's retries off.
const twilio = new TwilioClient({ accountSid, authToken, retry: { attempts: 0 } }); // or apiKeySid + authToken = key secret
const sms = new TwilioSmsSender(twilio, { messagingServiceSid, statusCallbackUrl });
await sms.send({ deliveryId, to: "+60123456789", text: "Your code is 123456" });
const lookup = await twilio.run((api) => api.lookupPhoneNumber("+60123456789", ["line_type_intelligence"]));
```

## Operations (`TwilioApi`, 18)

| Area | Operations |
| --- | --- |
| Messages | `createMessage`, `getMessage`, `listMessages`, `updateMessage` (redact or cancel), `deleteMessage` |
| Media | `listMessageMedia`, `getMessageMedia`, `deleteMessageMedia` |
| Messaging Services | `createMessagingService`, `getMessagingService`, `listMessagingServices`, `updateMessagingService`, `deleteMessagingService` |
| Sender pools | `addServicePhoneNumber`, `getServicePhoneNumber`, `listServicePhoneNumbers`, `removeServicePhoneNumber` |
| Lookup | `lookupPhoneNumber` (any data packages in `Fields`) |

Lists answer `{ items, nextPageToken, nextPage }`; pass `PageToken` and `Page` back to read on. Twilio serves each
product from its own host, so the kit's endpoint has no base URL and operations name full URLs.

Out of scope on purpose: Voice, Verify, Conversations, phone number purchase, short codes and alphanumeric senders
(not the SMS channel's work). A product adds them to `TwilioApi` the same way.

## `TwilioSmsSender` outcomes

| Twilio answers | Outcome |
| --- | --- |
| 201 | `sent` with the message SID |
| Error 21211, 21214, 21610, 21612, 21614 (`TWILIO_INVALID_NUMBER_CODES`) | `invalid-destination` (`code: message`) |
| Any other 4xx | `failed`, not retryable |
| 429, 5xx, timeout, lost connection | `failed`, retryable |
| An answer that cannot be read | `failed`, not retryable (the message may have gone out) |

## Callbacks

`twilioWebhookVerifier(authToken, publicUrl)` (X-Twilio-Signature), `TwilioStatusCallbackSchema`,
`TwilioInboundMessageSchema`, `isTwilioOptOut(body)` and `TWILIO_OPT_OUT_KEYWORDS`.

## Tests

Unit tests in `__tests__/`, 100% on all four coverage metrics (R11). A table test sends every operation through a
scripted client and fails if an operation is added without a case.
