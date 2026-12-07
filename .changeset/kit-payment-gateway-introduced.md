---
"@kit/payment-gateway": minor
---

Introduce `@kit/payment-gateway`: framework-free payment gateway adapters behind one port. Billplz and CHIP moved from the API's payments context, the fake gateway became the `./testing` entry, and HitPay is new (form-encoded payment requests, decimal amounts through integer-only money helpers, `Hitpay-Signature` webhooks, refunds through the succeeded charge, retryable 429s). Each adapter now also exposes `verifyCallback` and `callbackEnvelope`.
