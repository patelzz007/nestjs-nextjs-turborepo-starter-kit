# `@kit/payment-gateway`

The provider-neutral payment port and what every adapter shares. The adapters themselves are kits of their own:
[`@kit/billplz`](../billplz/README.md), [`@kit/chip`](../chip/README.md) and [`@kit/hitpay`](../hitpay/README.md). A deterministic fake and the
contract every adapter keeps are in `./testing`.

|                         |                                                                                  |
| ----------------------- | -------------------------------------------------------------------------------- |
| **Runtime**             | Node (server only: callbacks are verified with `node:crypto`)                    |
| **Licence**             | MIT. `"private": true` until the first publish (decision P4)                     |
| **Dependencies**        | `@kit/signature`, `@kit/effect` (types of its vendor errors); peer `zod`          |
| **Forbidden consumers** | Browser bundles. Web and mobile code may import `./contracts` only.              |

## Public exports

| Entry | What it gives |
| --- | --- |
| `@kit/payment-gateway` | The port, split by capability (ISP): `CheckoutPort`, `PaymentStatusPort`, `RefundPort`, `PaymentCallbackPort`, and `PaymentGatewayPort` (all of them plus `name`); its types (`CheckoutRequest`, `CheckoutSession`, `GatewayPaymentUpdate`, `GatewayCallback`, `GatewayCallbackEnvelope`, `RefundOutcome`); `PaymentGatewayError` and `paymentGatewayErrorOf(gateway)` (a `@kit/effect` vendor error → the port's error, retryable exactly when a retry can help); `SignedCallbackGateway` (the shared adapter base: keyed verifier + `verifyCallback`); `ProviderHttp` (a fetch-shaped seam, turned into Effect's client by `fetchLikeHttpClient`); `parseJsonBody`; `minorToDecimal` / `decimalToMinor` (integer only); `derivedDeliveryId`, `NO_ENVELOPE` |
| `@kit/payment-gateway/contracts` | `GatewayPaymentStatusSchema`, `GatewayCurrencySchema`, `GatewayNameSchema`: zod only, browser-safe (R8) |
| `@kit/payment-gateway/testing` | `FakePaymentGateway` (in memory, `signedCallback()` for tests), `fakeCallbackEnvelope`, `FAKE_SIGNATURE_SCHEME`; `verifyGatewayContract(subject)` and `CONTRACT_CHECKOUT`: the adapter contract, framework-free (it answers its findings; a test asserts `[]`) |

## The adapter contract

| Rule | What it checks |
| --- | --- |
| Checkout | `createCheckout` answers a non-empty provider id and an HTTPS checkout URL |
| Genuine callback | A paid callback verifies, concerns a payment, and reads as PAID for that checkout with its amount |
| Unsigned callback | Refused by `verifyCallback` and never read by `readCallback` |

The fake, Billplz, CHIP and HitPay all run it in their own tests.

## Errors

| Vendor error (`@kit/effect`) | `reason` | `retryable` |
| --- | --- | --- |
| Refused (4xx) | `HTTP 422` | no |
| Server error (5xx) | `HTTP 503` | yes |
| Rate limited (429) | `HTTP 429` | yes |
| Timeout | `no answer within 15000 ms` | yes |
| Unreachable | `unreachable (TransportError)` | yes |
| Unreadable answer | `unexpected answer` | no |

## Required models

None. The payments "base" (the payment aggregate, its tables, routes, refund policy and reconciliation) belongs to the
application.

## Tests

Unit tests in `__tests__/`, at 100% on all four coverage metrics (R11). Every declaration is documented under
`workspace/require-design-doc`.
