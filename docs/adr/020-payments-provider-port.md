---
title: "ADR 020: Payments as a Provider-Neutral Port (No Real Provider Yet)"
description: Payments and billing are modelled as a provider-neutral port with domain types and a fake adapter; no real provider (Stripe etc.) is integrated until the product needs one.
order: 115
author: Platform Team
category: Architecture decisions
date: 1790812800000
lastUpdated: 1790812800000
editedAt: 1795627860000
coverImage: /images/covers/adr/020-payments-provider-port.webp
tags:
  - adr
  - payments
  - billing
  - adapters
---

## ADR metadata

| Field | Value |
| --- | --- |
| Lifecycle | Accepted |
| Implementation | Implemented |
| Validity | Current |
| Supersedes | — |
| Superseded by | — |
| Amends | — |
| Amended by | — |
| Last verified | 2026-12-08 |

## Revision history

| Date | Change |
| --- | --- |
| 2026-12-08 | ADR Zero: the title's "no real provider yet" is historical. Billplz, CHIP and HitPay adapters now exist (`packages/billplz`, `packages/chip`, `packages/hitpay`), alongside the fake provider. The provider-neutral port is unchanged. |

## Status

Accepted (2026-10-01). **Phase A built (2026-11-03):** the port and the Billplz, CHIP and fake adapters (see Implementation notes). **Phase B built (2026-11-03):** persistence, endpoints, signed callbacks, reconciliation and the merchant portal's payment screens. (The "roadmap" this ADR originally referenced was retired.)

## Context

The platform spec (§33, §60) requires provider-neutral payment and billing concepts\
(`PaymentIntent`, capture, refund; `Plan`, `Subscription`, `Entitlement`, usage) with providers\
behind adapters, and warns against spreading provider SDK types through the domain. The repo has\
no payment code — only `Plan`, `OrganizationEntitlement` and `OrganizationQuota` tables.

## Decision

- Build the `PaymentProvider` port (intent, capture, refund, webhook verification) and the\
provider-neutral domain types, following the existing object-storage port/adapter pattern\
(DI tokens, adapters under the module).
- Model `Plan`, `Subscription` and `Entitlement` explicitly and evaluate entitlements instead of\
`if (plan === "PRO")` checks.
- Ship a deterministic **fake adapter** for tests and local development. No real provider (Stripe,\
PayPal) is integrated until a product needs one.
- Payment operations are idempotent by construction (`Idempotency-Key`, see\
[Error model](../technical/api/errors.md) and ADR 016).

## Consequences

- Products built on the starter plug in a real provider by writing one adapter, without touching\
domain code.
- No provider credentials, webhooks or PCI scope in the starter itself.
- The fake adapter must be kept honest by contract tests that a real adapter will also run.

## Implementation notes (2026-11-03)

The owner chose the first gateways: **Billplz** and **CHIP** (Malaysia).

| Piece | Where |
| --- | --- |
| Vocabulary | `packages/shared/src/contexts/payments/schemas/payments.ts`: `PaymentProviderName` (BILLPLZ, CHIP, FAKE), `PaymentStatus` (PENDING, PAID, FAILED, CANCELLED, REFUNDED), MYR, amount limits |
| Domain | `apps/api/src/contexts/payments/domain/`: `PaymentIntent` and `paymentStatusChange` (repeats are no-ops; news that would move a payment backwards is ignored, so retried and reordered callbacks are safe) |
| Port | `application/ports/payment-provider.port.ts`: `createCheckout`, `fetchStatus`, `refund` (refunded / pending / unsupported), `readCallback` (signature first; `null` = refuse) |
| Billplz | `infrastructure/providers/billplz.provider.ts`: Bills v3, Basic auth, `x_signature` HMAC-SHA256 over sorted `key+value` pairs joined with \` |
| CHIP | `infrastructure/providers/chip.provider.ts`: Purchases API v1, Bearer auth, `X-Signature` RSA PKCS#1 v1.5 / SHA-256 over the raw body with the company public key; refunds through the API |
| Fake | `infrastructure/providers/fake.provider.ts`: in memory, HMAC-signed callbacks |
| Contract tests | `infrastructure/providers/__tests__/payment-provider.contract.spec.ts`: every adapter runs the same cases |

### Phase B (2026-11-03)

| Piece | Where |
| --- | --- |
| Tables | `PaymentIntent` (never deleted; unique `tenantId + idempotencyKey` and `provider + providerPaymentId`) and `PaymentEvent` (append-only: one row per checkout, callback, reconciliation and refund). In the single init migration (`20261103083410_init`, the twelfth pre-release reset) |
| RLS | Tenant members read their tenant's rows; every write runs as a system operation: `payments.intent.create`, `payments.callback.apply`, `payments.reconcile`, `payments.refund` |
| Capability | `merchant:manage_payments` (owners and managers), checked in the service before any gateway call |
| Service | `application/services/payments.service.ts`: `create`, `list`, `get`, `refund`, `applyCallback`, `reconcile` |
| Tenant API | `GET/POST /tenants/:tenantSlug/payments`, `GET …/providers` (the gateways set up here, and whether each refunds), `GET …/:paymentId`, `POST …/:paymentId/refund` |
| Callbacks | `POST /payments/callbacks/{billplz,chip,fake}`: public, rate-limited, verified over the raw body; a bad signature answers 401 and changes nothing |
| Reconciliation | `presentation/jobs/payment-reconciliation.cron.ts`: every 10 minutes, asks the gateway about payments open past `RECONCILE_AFTER_MS` (lost callbacks) |
| Config | `BILLPLZ_*`, `CHIP_*`, `PAYMENTS_FAKE_SECRET` (`apps/api/.env.example`). A gateway is on only when all its settings are set; a half-set gateway, Billplz's sandbox on deployed production, and the fake gateway in production are refused at boot |
| Refunds | `PAYMENT_PROVIDER_REFUNDS` in `@workspace/shared` says which gateways refund through their API (CHIP, fake: yes; Billplz: no). The API's `refundable` and the merchant screens both read it |
| Merchant portal | `apps/merchant/contexts/payments/`: `/t/:slug/payments` (list), `/payments/new` (choose a configured gateway, amount in ringgit, customer), `/payments/:id` (status, checkout link to copy or open, refund behind a confirmation). Gated by `merchant:manage_payments`; "Payments" in the sidebar under Operations |
| Tests | `payments.service.spec.ts` (in-memory repository plus the fake gateway), config rules, `e2e/payments.e2e-spec.ts` over HTTP against a real database |

**Idempotency.** `POST` is `@Idempotent({ required: true })`, the platform's rule (8–128 characters; a concurrent duplicate waits for the first and replays it), and the key is also stored on the payment (unique per tenant) as the final guard. Retrying with the same key and the same request returns the same payment. The same key with a different request is refused (409 `IDEMPOTENCY_KEY_REUSED`). The checkout is opened at the gateway *outside* the database transaction; if the gateway refuses, the payment is closed as CANCELLED, so no half-made payment stays open.

**Safety rules.** A payer is only ever sent back to one of the platform's own apps (`returnUrl` origin checked). A callback whose amount differs from the payment is recorded as IGNORED and never marks it paid. A verified callback for an unknown payment is acknowledged (200) so the gateway stops retrying, and logged.

## Amendment (2026-12-03): the adapters move to `@kit/payment-gateway`, and HitPay is the third gateway

The owner's rule (packages plan §4b, ADR 099): the payments **base** stays in the app (the `PaymentIntent` aggregate,
its tables, routes, inbox, refund policy, reconciliation and every page), and everything specific to one gateway is in
the public, framework-free package `@kit/payment-gateway`.

| Piece | Where now |
| --- | --- |
| Port | `PaymentGatewayPort` in `@kit/payment-gateway`, split by capability since 2026-12-04 (`CheckoutPort`, `PaymentStatusPort`, `RefundPort`, `PaymentCallbackPort`), with its own status, currency and gateway-name schemas (`./contracts`). Each adapter also exposes `verifyCallback` and `callbackEnvelope` (the delivery id, from signed fields) |
| Adapters | One kit per gateway since 2026-12-04 (task 8-5), each in Effect with a Promise façade and the provider's full API: `@kit/billplz`, `@kit/chip` (Collect and Send), `@kit/hitpay`. The fake and the shared adapter contract (`verifyGatewayContract`) are in `@kit/payment-gateway/testing` |
| App wiring | `ConfiguredPaymentProviders` builds the configured adapters from plain settings, and `DomainErrorPaymentGateway` turns the package's `PaymentGatewayError` into the platform's `PaymentProviderError` (400). `paymentStatusOf` maps the package's statuses with one exhaustive switch, and `payment-callback-profiles.ts` turns each adapter's envelope into the inbound receiver's profile (ADR 081). |
| HitPay | `HITPAY_API_KEY`, `HITPAY_SALT`, `HITPAY_SANDBOX` (all-or-none; sandbox refused on deployed production). `POST /payments/callbacks/hitpay`. Refundable through the API. Enum value `HITPAY` in `PaymentProvider` and `ReceivedWebhookProvider` (migration `20261203120000_hitpay_provider`). |

**HitPay callbacks are registered in its dashboard**, not sent per payment: Developers → Webhook Endpoints →
`https://<api>/api/v1/payments/callbacks/hitpay`, events `payment_request.completed` and `payment_request.failed`.
`HITPAY_SALT` is **that endpoint's** salt, not the API key's salt on the Developers page. HitPay accepts only public
HTTPS URLs, so local testing needs a tunnel. Setup: [the HitPay runbook](../technical/operations/hitpay-setup.md).
