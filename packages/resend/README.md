# `@kit/resend`

Resend in Effect, with a Promise façade, an `EmailTransport` for [`@kit/email`](../email/README.md), and the webhook
verifier and delivery-event mapping. Built from Resend's public API reference (https://resend.com/docs/api-reference,
read 2026-12-04); no test calls Resend (decision E8: scripted HTTP only). It replaces the `resend` npm SDK.

|                         |                                                                                                    |
| ----------------------- | -------------------------------------------------------------------------------------------------- |
| **Runtime**             | Node (server only); `@kit/resend/contracts` is plain Zod and safe anywhere                         |
| **Licence**             | MIT. `"private": true` until the first publish (decision P4)                                       |
| **Dependencies**        | `@kit/effect`, `@kit/email`, `@kit/signature`; peers `effect`, `@effect/platform-node`, `zod`      |
| **Forbidden consumers** | Browser bundles (the root entry)                                                                   |

## Use

```ts
const resend = new ResendClient({ apiKey }); // retry and timeoutMs optional
const transport = new ResendEmailTransport(resend); // tag "email_log_id", idempotency key "email-log/<id>"
const { providerMessageId } = await transport.deliver(outboundEmail);
const domains = await resend.run((api) => api.listDomains());
await resend.dispose(); // on shutdown
```

Effect code uses `resend.api` (a `ResendApi`) and provides the kit's layer itself.

## Operations (`ResendApi`, 74)

| Area | Operations |
| --- | --- |
| Emails | `sendEmail`, `sendBatch` (both take an idempotency key), `getEmail`, `rescheduleEmail`, `cancelEmail`, `listEmails`, `listEmailAttachments`, `getEmailAttachment` |
| Received emails | `listReceivedEmails`, `getReceivedEmail`, `listReceivedEmailAttachments`, `getReceivedEmailAttachment` |
| Domains | `createDomain`, `listDomains`, `getDomain`, `updateDomain`, `verifyDomain`, `deleteDomain` |
| API keys | `createApiKey`, `listApiKeys`, `renameApiKey`, `deleteApiKey` |
| Contacts | `createContact`, `listContacts`, `getContact`, `updateContact`, `deleteContact`, `addContactToSegment`, `listContactSegments`, `removeContactFromSegment`, `getContactTopics`, `updateContactTopics` |
| Segments | `createSegment`, `listSegments`, `getSegment`, `renameSegment`, `deleteSegment`, `listSegmentContacts` |
| Topics | `createTopic`, `listTopics`, `getTopic`, `updateTopic`, `deleteTopic` |
| Broadcasts | `createBroadcast`, `listBroadcasts`, `getBroadcast`, `updateBroadcast`, `sendBroadcast`, `cancelBroadcast`, `deleteBroadcast`, `duplicateBroadcast` |
| Templates | `createTemplate`, `listTemplates`, `getTemplate`, `updateTemplate`, `deleteTemplate`, `publishTemplate`, `duplicateTemplate` |
| Suppressions | `addSuppression`, `addSuppressions`, `listSuppressions`, `getSuppression`, `removeSuppression`, `removeSuppressions` |
| Webhooks | `createWebhook`, `listWebhooks`, `getWebhook`, `updateWebhook`, `deleteWebhook`, `rotateWebhookSecret`, `listWebhookEvents`, `getWebhookEvent`, `listWebhookEventAttempts`, `replayWebhookEvent` |

Lists answer `{ items, hasMore }`; page with `{ limit, after, before }`.

Out of scope on purpose: agent inboxes, automations, custom events, OAuth apps, request logs, contact imports and
contact properties, and domain claiming. A product that needs one adds it to `ResendApi` the same way.

## `ResendEmailTransport`

| Failure | Kind |
| --- | --- |
| A refusal Resend names as final (`validation_error`, `invalid_api_key`, `daily_quota_exceeded`, …) | `rejected` |
| Any other refusal name (`concurrent_idempotent_requests`), or an unnamed 409 | `transient` |
| An unnamed 4xx | `rejected` |
| HTTP 429 (a rate limit, or a quota answered as 429) | `rate-limited` |
| Timeout, lost connection, 5xx, unreadable answer | `transient` (already retried by the call policy) |

A quota answered with 429 reads as `rate-limited`, not `rejected`: the kit keeps no body for a 429. Neither is retried
now, so a product treats them alike.

## Webhooks

| Export | What it does |
| --- | --- |
| `resendWebhookVerifier(secret, now)` | The Standard Webhooks (Svix) verifier of one endpoint |
| `ResendWebhookEventSchema` | The verified body (`@kit/resend/contracts`) |
| `resendDeliveryStatusOf(type)` | `sent`, `delivered`, `bounced`, `complained`, `failed`, or null |
| `resendDeliveryDetailOf(event, max)` | The bounce or complaint reason, capped |
| `resendTagOf(event, tag)` | The email log id the send was tagged with |

## Tests

Unit tests in `__tests__/`, 100% on all four coverage metrics (R11). A table test sends every operation through a
scripted client and fails if an operation is added without a case.
