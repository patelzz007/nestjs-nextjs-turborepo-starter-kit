# `@kit/hitpay`

HitPay in Effect, with a Promise façade and a `PaymentGatewayPort` adapter. Built from HitPay's public API reference
(https://docs.hitpayapp.com/apis, read 2026-12-04); no test calls HitPay (decision E8: scripted HTTP only).

|                         |                                                                         |
| ----------------------- | ----------------------------------------------------------------------- |
| **Runtime**             | Node (server only)                                                      |
| **Licence**             | MIT. `"private": true` until the first publish (decision P4)            |
| **Dependencies**        | `@kit/effect`, `@kit/payment-gateway`, `@kit/signature`; peers `effect`, `@effect/platform-node`, `zod` |
| **Forbidden consumers** | Browser bundles                                                         |

## Use

```ts
const hitpay = new HitpayClient({ apiKey, salt, sandbox: true }); // retry and timeoutMs optional
const request = await hitpay.run((api) => api.createPaymentRequest({ amount: minorToDecimal(1000), currency: "MYR", reference_number: orderId }));
await hitpay.dispose(); // on shutdown
```

Effect code uses `hitpay.api` (a `HitpayApi`) and provides the kit's layer itself.

## Operations (`HitpayApi`)

| Area | Operations |
| --- | --- |
| Payment requests | `createPaymentRequest`, `listPaymentRequests`, `getPaymentRequest`, `updatePaymentRequest`, `deletePaymentRequest` |
| Charges | `listCharges`, `getCharge`, `listPaymentAttempts` |
| Refunds | `createRefund`, `getRefund` |
| Balances and payouts | `listBalances`, `listBalanceTransactions`, `listPayouts`, `getPayout` |
| Recurring billing | `createSubscriptionPlan`, `listSubscriptionPlans`, `getSubscriptionPlan`, `updateSubscriptionPlan`, `deleteSubscriptionPlan`, `createRecurringBilling`, `listRecurringBillings`, `getRecurringBilling`, `updateRecurringBilling`, `deleteRecurringBilling`, `chargeSavedCard` |
| Webhook endpoints | `createWebhookEndpoint`, `listWebhookEndpoints`, `getWebhookEndpoint`, `updateWebhookEndpoint`, `deleteWebhookEndpoint` |

Out of scope on purpose: HitPay's shop and point-of-sale APIs (products, categories, coupons, orders, customers, staff,
locations, terminals, invoices, static QR, virtual accounts, notifications). They are a store back office, not a payment
gateway; a product that needs them adds operations to `HitpayApi` the same way.

## Webhooks

| Export | What it does |
| --- | --- |
| `HITPAY_SIGNATURE_SCHEME` | `Hitpay-Signature`: hex HMAC-SHA256 of the raw body under the endpoint's salt |
| `hitpayEventOf` | `payment_request`, a `charge` of a payment request, or `other` (payouts, orders, invoices, transfers, …) |
| `hitpayCallbackEnvelope` | The delivery id derived from signed fields (`id:status:updated_at`, or `object:id:type:updated_at`) |
| `hitpayStatusOf` | HitPay's status → `PENDING`, `PAID`, `FAILED`, `CANCELLED`, `REFUNDED` |

## `HitpayPaymentGateway`

A checkout is a payment request (the payment id as `reference_number`, the amount as a decimal string); refunds go
against the request's succeeded charge; a charge webhook reads the request's status from HitPay; `client` exposes the
full API. It passes `verifyGatewayContract`.

## Tests

Unit tests in `__tests__/`, 100% on all four coverage metrics (R11). A table test sends every operation through a
scripted client and fails if an operation is added without a case.
