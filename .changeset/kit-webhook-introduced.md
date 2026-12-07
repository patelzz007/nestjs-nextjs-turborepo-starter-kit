---
"@kit/webhook": minor
---

Introduce `@kit/webhook`: webhooks in both directions. Inbound: `InboundWebhookReceiver` (verify, claim the delivery once, hand it over, record the outcome), the provider-profile helpers and the kept-header allowlist. Outbound: the `WebhookEndpoint` aggregate (generic over the product's event types), the `WebhookDeliveryEngine` (fan-out, signed delivery outside transactions, retries with back-off and jitter, auto-disable), the retry policy and signing. Ships the four tables as a model fragment (`./prisma`), their security declarations, seed builders and `./contracts` (shared narrows them with its catalogue). Moved from the API's webhooks context; the provider profiles, the event catalogue, the Prisma repositories, the controllers and the jobs stay in the application.
