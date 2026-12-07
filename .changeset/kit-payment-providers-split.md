---
"@kit/payment-gateway": minor
"@kit/billplz": minor
"@kit/chip": minor
"@kit/hitpay": minor
"@kit/signature": minor
"@kit/effect": minor
---

Split the payment gateways into kits of their own, in Effect with Promise façades, covering each provider's public API.

- `@kit/payment-gateway` keeps the port, now split by capability (`CheckoutPort`, `PaymentStatusPort`, `RefundPort`, `PaymentCallbackPort`), plus `paymentGatewayErrorOf`, the `SignedCallbackGateway` base, the money helpers, the fake and a framework-free `verifyGatewayContract`. The `./billplz`, `./chip` and `./hitpay` entries are removed.
- `@kit/billplz`: collections (v4 split rules, receipts), bills and transactions, payment methods, FPX banks and gateway codes, bank account verification, payouts, Senangpay and OCBC card tokens, and the X Signature for callbacks, redirects and cards (moved from `@kit/signature`).
- `@kit/chip`: CHIP Collect (purchases, capture, stored cards, refunds, clients, webhooks, balance, turnover, statements) and CHIP Send (accounts, budget allocations, bank accounts, send instructions, groups, webhooks, the per-request epoch/checksum).
- `@kit/hitpay`: payment requests, charges and attempts, refunds, balances, payouts, subscription plans, recurring billing and saved-card charges, webhook endpoints.
- `@kit/signature`: `RsaHeaderVerifier` takes the digest (SHA-256 or SHA-512); the Billplz scheme moved to `@kit/billplz`.
- `@kit/effect`: `VendorApi` and `VendorFacade` (the bases every vendor kit builds on), `withQuery`, `JsonBody`, and `fetchLikeHttpClient` (a fetch-shaped function as Effect's `HttpClient`).

A dropped connection to a gateway is now retried and reported as a retryable `PaymentGatewayError` ("unreachable"), instead of escaping as a raw `TypeError`.
