---
"@kit/email": minor
"@kit/resend": minor
---

Introduce the email kits.

- `@kit/email`: the provider-neutral layer — the `EmailTransport` port and `EmailTransportError` (`transient`, `rejected`, `rate-limited`), the responsive `BaseEmailTemplate` with escaping building blocks and an overridable theme (`EmailTheme`, `accentPalettesFor`), RFC 8058 `listUnsubscribeHeaders`, a design-your-own `StarterEmailTemplate`, a `MailpitEmailTransport` for local development, and the accent / CTA / render-context / Mailpit contracts (`@kit/email/contracts`).
- `@kit/resend`: Resend in Effect with a Promise façade (`ResendClient`), 74 operations across emails, received emails, domains, API keys, contacts, segments, topics, broadcasts, templates, suppressions and webhooks; `ResendEmailTransport` (idempotency key and log-id tag per send, failures classified by Resend's error name); `resendWebhookVerifier` (Standard Webhooks), `resendDeliveryStatusOf`, `resendDeliveryDetailOf`, `resendTagOf`; the webhook event contracts (`@kit/resend/contracts`). It replaces the `resend` npm SDK.
