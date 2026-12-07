# `@kit/chip`

CHIP Collect (payments in) and CHIP Send (payouts) in Effect, with Promise façades and a `PaymentGatewayPort` adapter.
Built from CHIP's public OpenAPI documents (`chip-collect.yaml`, `chip-send.yaml` at https://docs.chip-in.asia, read
2026-12-04); the Send checksum test uses CHIP's own worked example. No test calls CHIP (decision E8).

|                         |                                                                         |
| ----------------------- | ----------------------------------------------------------------------- |
| **Runtime**             | Node (server only)                                                      |
| **Licence**             | MIT. `"private": true` until the first publish (decision P4)            |
| **Dependencies**        | `@kit/effect`, `@kit/payment-gateway`, `@kit/signature`; peers `effect`, `@effect/platform-node`, `zod` |
| **Forbidden consumers** | Browser bundles                                                         |

## Use

```ts
const chip = new ChipClient({ secretKey, brandId, publicKeyPem });
const methods = await chip.run((api) => api.listPaymentMethods({ brand_id: brandId, currency: "MYR" }));

const send = new ChipSendClient({ apiKey, apiSecret, sandbox: true }); // signs every request with epoch + checksum
await send.run((api) => api.createSendInstruction({ bank_account_id, amount: minorToDecimal(10_000), email, description, reference }));
```

## Operations

| API | Area | Operations |
| --- | --- | --- |
| `ChipCollectApi` | Purchases | `createPurchase`, `getPurchase`, `cancelPurchase`, `releasePurchase`, `capturePurchase`, `chargePurchase`, `deleteRecurringToken`, `refundPurchase`, `markPurchaseAsPaid`, `resendInvoice` |
| | Payment methods | `listPaymentMethods` |
| | Clients and stored cards | `createClient`, `listClients`, `getClient`, `replaceClient`, `updateClient`, `deleteClient`, `listRecurringTokens`, `getRecurringToken`, `deleteClientRecurringToken` |
| | Webhooks | `createWebhook`, `listWebhooks`, `getWebhook`, `replaceWebhook`, `updateWebhook`, `deleteWebhook` |
| | Account | `getPublicKey`, `getBalance`, `getTurnover`, `createCompanyStatement`, `getCompanyStatement`, `cancelCompanyStatement` |
| `ChipSendApi` | Accounts and limits | `listAccounts`, `listSendLimits`, `createSendLimit`, `getSendLimit`, `resendApprovalRequests` |
| | Bank accounts | `listBankAccounts`, `createBankAccount`, `getBankAccount`, `deleteBankAccount`, `resendBankAccountWebhook` |
| | Send instructions | `listSendInstructions`, `createSendInstruction`, `getSendInstruction`, `deleteSendInstruction`, `resendSendInstructionWebhook` |
| | Groups | `listGroups`, `createGroup`, `getGroup`, `renameGroup`, `deleteGroup` |
| | Webhooks | `listWebhooks`, `createWebhook`, `getWebhook`, `updateWebhook`, `deleteWebhook` |

## Signatures

| Message | Scheme | Verifier |
| --- | --- | --- |
| Collect success callback | RSA-SHA256, company public key, `X-Signature` | `chipCollectVerifier(publicKeyPem)` (the gateway uses it) |
| Collect webhook | RSA-SHA256, the webhook's `public_key` | `chipCollectVerifier(webhook.public_key)` |
| Send webhook | RSA-SHA512, the webhook's `public_key` | `chipSendVerifier(webhook.public_key)` |
| Send request | `epoch` + hex HMAC-SHA512(`epoch + apiKey`, apiSecret) | `chipSendSignatureHeaders`, applied per request (retries re-sign) |

## `ChipPaymentGateway`

A checkout is a purchase of one product (the payment id as `reference`); refunds go through the API (`pending_refund`
→ `pending`); `client` exposes the full Collect API. It passes `verifyGatewayContract`.

## Tests

Unit tests in `__tests__/`, 100% on all four coverage metrics (R11), with table tests over every Collect and Send
operation.
