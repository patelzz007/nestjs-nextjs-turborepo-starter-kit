---
"@kit/payment-gateway": minor
---

`PaymentGatewayPort` gains `concernsPayment(callback)`, so a verified event that isn't about a payment is acknowledged instead of refused (and retried).

The HitPay adapter routes every event by `Hitpay-Event-Object`:
- **Payment request events** are read as before.
- **A charge that paid a payment request** (`charge.created`, `charge.updated`, which covers a refund made in the dashboard) reads that request's status from HitPay.
- **Payouts, orders, invoices, beneficiaries, remitters, transfers and recurring billing** are not payment news. They are named `object.type`, with a delivery id of `object:id:type:updated_at`.

New exports: `hitpayEventOf`, `HITPAY_EVENT_OBJECT_HEADER`, `HITPAY_EVENT_TYPE_HEADER`.
