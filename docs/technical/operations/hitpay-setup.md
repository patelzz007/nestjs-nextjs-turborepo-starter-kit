---
title: Setting Up HitPay
description: "Connect HitPay as a payment gateway: the three settings, registering the webhook in HitPay's dashboard (and through a tunnel on a laptop), and checking a sandbox payment end to end."
order: 342
author: Platform Team
category: Operations
date: 1796256000000
lastUpdated: 1796256000000
editedAt: 1796256000000
coverImage: /images/covers/technical/operations/hitpay-setup.webp
tags:
  - operations
  - payments
  - webhooks
---

HitPay is the third payment gateway (ADR 020, amended 2026-12-03). Its adapter (`HitpayPaymentGateway`) and the rest of HitPay's API live in `@kit/hitpay`.
The API turns it on when both of its secrets are set.

## 1. The settings

| Variable | Where it comes from | Notes |
|---|---|---|
| `HITPAY_API_KEY` | HitPay dashboard → Developers → API Keys | Sent as `X-BUSINESS-API-KEY` |
| `HITPAY_SALT` | HitPay dashboard → Developers → Webhook Endpoints → *your endpoint* → Salt | The salt of the **webhook endpoint**, not the API key's salt on the Developers page. It verifies `Hitpay-Signature`. |
| `HITPAY_SANDBOX` | `true` or `false` | Defaults to on outside production. Refused on a deployed production server. |

Set both secrets or neither: the API refuses to start with half a gateway.

The sandbox is a **separate HitPay account**: sign up at `https://dashboard.sandbox.hit-pay.com` (it needs no business
verification) and take the keys from that dashboard. A key from the live dashboard starts with `live_`, and the sandbox
API refuses it ("live API key in a sandbox environment"). Keep live keys out of development `.env` files.

## 2. Register the webhook

HitPay posts a payment request's news to a webhook registered **once in its dashboard**. Its per-request `webhook`
field is deprecated, and the API doesn't send it.

1. In the dashboard (sandbox or live), open **Developers → Webhook Endpoints → New Webhook**.
2. Name it after the environment, and set the URL to `https://<api-host>/api/v1/payments/callbacks/hitpay`.
3. Select at least `payment_request.completed`, `payment_request.failed`, `charge.created` and `charge.updated`.
   Ticking every event is safe. The API routes each one by its `Hitpay-Event-Object` header:
   - **Payment request events** update the payment.
   - **A charge that paid a payment request** makes the API read that request's status from HitPay. This is how a
     refund made in HitPay's dashboard reaches the payment.
   - **Payout, order, invoice, beneficiary, remitter, transfer and recurring-billing events** are verified, recorded as
     `IGNORED` in Admin → Webhooks → Received, and answered 200, so HitPay does not retry them. They change nothing.
4. Save, open the endpoint, copy its **salt** into `HITPAY_SALT`, and restart the API.

HitPay accepts only public HTTPS URLs; loopback and private addresses are refused. On a laptop, open a tunnel to the API
and register the tunnel's URL:

```bash
cloudflared tunnel --url http://localhost:8080   # prints https://<random>.trycloudflare.com
```

A quick tunnel's URL changes every time it starts, so update the endpoint (or create a new one, with a new salt) each time.

## 3. Check it end to end (sandbox)

| Step | How | What you should see |
|---|---|---|
| Checkout | Merchant portal → Payments → New payment → HitPay | A payment in `PENDING` with a `securecheckout.sandbox.hit-pay.com` link |
| Pay | Open the link, pay with a sandbox test method | HitPay redirects back to the merchant portal |
| Callback | Admin → Webhooks → Received, provider HitPay | A `VALID` / `RECORDED` row. The payment turns `PAID`. |
| Refund | The payment's page → Refund | `REFUNDED` (or pending until HitPay answers) |
| Reconciliation | Leave a payment open past 15 minutes | The 10-minute job reads its status from HitPay |

## 4. Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| Every HitPay callback is `INVALID` | `HITPAY_SALT` is the API key's salt, or belongs to another endpoint | Copy the salt from the webhook endpoint the callbacks are sent to |
| `NOT_CONFIGURED` rows | One of the two secrets is missing on this server | Set both and restart |
| Refund answers "no succeeded charge to refund" | The payment request has no succeeded charge yet | Wait for the payment to complete. HitPay refunds charges, not requests. |
| A refund made in HitPay's dashboard does not show | The endpoint isn't subscribed to `charge.updated`, or the charge carries no `payment_request_id` | Tick the charge events. A charge with no payment request (a POS or invoice charge) isn't one of this platform's payments. |
| The checkout page says "Not ready to accept payment — this merchant hasn't completed their payment setup yet" | The HitPay account (sandbox too) has no payment method switched on | In HitPay's dashboard, open Settings → Payment Methods (or "Finish your setup") and enable at least one method, for example cards. Then open a new checkout. |
| Admin → Webhooks → Received shows HitPay rows as `IGNORED` | They are payouts, orders, invoices, transfers and the like: verified, recorded, nothing to change | Expected |
| `PaymentProviderError` mentioning HTTP 429 | HitPay's rate limit (70 payment requests a minute, 400 calls overall) | Retry later |
