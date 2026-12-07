# `@kit/billplz`

Billplz in Effect, with a Promise façade and a `PaymentGatewayPort` adapter. Built from Billplz's public API reference
(https://billplz.github.io/api_slate, read 2026-12-04); the X Signature tests use the reference's own worked examples.
No test calls Billplz (decision E8).

|                         |                                                                         |
| ----------------------- | ----------------------------------------------------------------------- |
| **Runtime**             | Node (server only)                                                      |
| **Licence**             | MIT. `"private": true` until the first publish (decision P4)            |
| **Dependencies**        | `@kit/effect`, `@kit/payment-gateway`, `@kit/signature`; peers `effect`, `@effect/platform-node`, `zod` |
| **Forbidden consumers** | Browser bundles                                                         |

## Use

```ts
const billplz = new BillplzClient({ apiKey, collectionId, xSignatureKey, sandbox: true });
const banks = await billplz.run((api) => api.listFpxBanks());
```

## Operations (`BillplzApi`)

| Area | Operations |
| --- | --- |
| Collections (v4) | `createCollection` (up to two split recipients), `getCollection`, `listCollections`, `createOpenCollection`, `getOpenCollection`, `listOpenCollections`, `activateCollection`, `deactivateCollection`, `getReceiptDelivery`, `setReceiptDelivery` |
| Bills | `createBill`, `getBill`, `deleteBill`, `listBillTransactions` |
| Payment options | `listPaymentMethods`, `updatePaymentMethods`, `listFpxBanks`, `listPaymentGateways` (direct-to-gateway codes) |
| Checks | `checkRegistration`, `getWebhookRank` |
| Bank account verification | `listBankAccounts`, `getBankAccount`, `createBankAccount` |
| Payouts (v4) | `createPayoutCollection`, `getPayoutCollection`, `createPayout`, `getPayout` |
| Cards (Senangpay) | `createCard`, `deleteCard`, `chargeCard`, `preauthorizeCard`, `capturePreauthorization` |
| Cards (OCBC) | `createOcbcCard`, `deleteOcbcCard`, `chargeOcbcCard` |

Not covered: uploading a collection logo or open-collection photo (multipart uploads; set them in the dashboard).

## X Signature

Moved here from `@kit/signature` (decision of 2026-12-04). `BillplzSignatureVerifier` checks bill and payout callbacks
(`x_signature`) and card callbacks (`checksum`, `BILLPLZ_CARD_CHECKSUM_FIELD`); `readBillplzRedirect` checks and reads a
payer's redirect (`billplz[x_signature]`); `billplzSignature` / `billplzSignatureSource` build the signature.

## `BillplzPaymentGateway`

A checkout is a bill in the configured collection (the payment id as `reference_1`). Billplz has no refund API, so
`refund` answers `unsupported`; a bank-transfer refund is a payout through `client`. It passes `verifyGatewayContract`.

## Tests

Unit tests in `__tests__/`, 100% on all four coverage metrics (R11), with a table test over every operation.
