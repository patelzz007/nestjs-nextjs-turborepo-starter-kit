# `@kit/webhook`

Webhooks in both directions. **Inbound**: the one path every received webhook takes. The signature is checked before the body is read; the delivery is claimed once by (provider, delivery id), so a redelivery is answered without being processed again; it is handed to the module that owns it; and the outcome is recorded with the HTTP status the provider got. No payload is kept, only its hash, its size and an allowlist of headers. **Outbound**: an integrator's endpoint (subscribed types, secret rotation with a grace period, switching itself off after repeated failures) and the delivery pipeline. Each event fans out to one delivery per subscribed endpoint; every POST is signed (`Webhook-Signature: t=…,v1=…`), sent outside any transaction, and retried with exponential back-off and jitter until it succeeds or is DEAD.

| | |
|---|---|
| **Runtime** | Node (the root entry); `./contracts` is platform-neutral |
| **Licence** | MIT. `"private": true` until the first publish (decision P4) |
| **Forbidden consumers** | Browser and mobile bundles may import `./contracts` only |

## Public exports

| Entry | What it gives |
|---|---|
| `@kit/webhook` | Inbound: `InboundWebhookReceiver`, the store and failure-reader ports, `InboundWebhookProfile` with `deliveryIdOf` / `eventTypeOf`, `keptHeaders` with `STANDARD_KEPT_WEBHOOK_HEADERS`. Outbound: `WebhookEndpoint` (generic over the product's event types), `WebhookDeliveryEngine`, the repository, secrets and sender ports, the retry policy, signing, domain events and errors. Plus the tables' security declarations and the seed builders |
| `@kit/webhook/contracts` | Statuses, budgets, signature header names, URL and secret rules, and the endpoint / delivery / received-row fields before the product's catalogue narrows them |
| `@kit/webhook/prisma` | The model fragment: `ReceivedWebhook`, `WebhookEndpoint`, `WebhookEvent`, `WebhookDelivery` and their enums |

## What the product supplies

| Piece | Why it is the product's |
|---|---|
| The event catalogue (`WebhookEventCatalogue`, `WebhookDeliveryCatalogue`: which types exist, the test type, the envelope) | Which events a product emits is its own |
| `enum ReceivedWebhookProvider` and each provider's profile and verifier | Which services may call it is its own |
| The repositories over its database, the unit of work, the system-operation names | One Prisma client and one transaction belong to the application (R3) |
| `onEndpointAutoDisabled` (for example notifying a tenant's owners) | How people are told is the product's |
| The secrets port (sealing with its key ring), the sender (an SSRF-guarded HTTP client), the routes and who may call them | |
| A logger (`WebhookDeliveryLog`, `InboundWebhookLog`; a NestJS `Logger` fits) | |

## Required models and security

Include the fragment with `// @fragment @kit/webhook`. It needs the product's `enum ReceivedWebhookProvider`, `model Tenant` (back-relations `webhookEndpoints`, `webhookEvents`) and `model User` (back-relation `webhookEndpointsCreated`, relation `"WebhookEndpointCreator"`). List `WEBHOOK_ENDPOINT_POLICIES`, `WEBHOOK_DELIVERY_POLICIES`, `WEBHOOK_EVENT_POLICIES` and `RECEIVED_WEBHOOK_POLICIES` under their tables. The product's catalogue must hold the `WEBHOOK` resource with `READ`, `CREATE`, `UPDATE` and `DELETE`, and its generator must implement the one-off rule `webhookEventAppend` (`INSERT WITH CHECK ("fannedOutAt" IS NULL)`) (R5, R6). The error codes (`WebhookErrorCode`) must be on the product's error-code list.

## Tests

Unit tests in `__tests__/`, 100% on all four coverage metrics (R11). Database and HTTP end-to-end tests stay in the application that uses the package.
