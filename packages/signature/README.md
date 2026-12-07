# `@kit/signature`

Webhook and callback signature checks over the exact bytes a request arrived with (ADR 081). Each scheme is a
verifier keyed with the provider's secret or public key; it answers `VALID`, `MISSING` (nothing to check) or
`INVALID` (wrong key, other bytes, or a signed timestamp outside the provider's tolerance), compares in constant
time, and never reads a field of the body as trusted before `VALID`.

| | |
|---|---|
| **Runtime** | Node (`node:crypto`). No dependencies, no framework: usable from NestJS, Express, Fastify or a worker |
| **Licence** | MIT. `"private": true` until the first publish (decision P4) |
| **Forbidden consumers** | Browser and React Native bundles (it uses `node:crypto` and `Buffer`) |

## Public exports

| Export | What it is |
|---|---|
| `inboundWebhookRequest(rawBody, headers)`, `presentHeader`, `InboundWebhookRequest`, `InboundWebhookHeaders` | A request as it arrived: the raw body and lower-cased headers (a repeated header joined with `, `) |
| `WebhookSignatureVerifier`, `SignatureCheck`, `RejectedSignatureCheck`, `EpochMsSource`, `VALID_SIGNATURE`, `missingSignature`, `invalidSignature`, `constantTimeEquals` | The verifier port, its verdicts, and a length-independent constant-time comparison |
| `formFields(rawBody)` | The fields of a form body, in order (a repeated field keeps its last value) |
| `HmacSha256HeaderVerifier`, `hmacSha256HeaderSignature`, `HmacSha256HeaderScheme` | Hex HMAC-SHA256 of the raw body in a header, with an optional prefix (GitHub `sha256=`, the fake payment gateway) |
| `RsaHeaderVerifier`, `RsaSha256HeaderVerifier`, `RsaSignatureDigest` | Base64 RSA (PKCS#1 v1.5) signature of the raw body in a header, over SHA-256 (CHIP Collect) or SHA-512 (CHIP Send); a malformed key or signature is refused, never a crash |

Billplz's `x_signature` moved to `@kit/billplz` (decision of 2026-12-04): it is one provider's scheme, not a shared one.
| `StandardWebhooksVerifier`, `standardWebhookHeaders`, `missingStandardWebhookHeaders`, `StandardWebhookHeaders`, `STANDARD_WEBHOOKS_TOLERANCE_SECONDS` | Standard Webhooks / Svix (Resend): `webhook-*` or `svix-*` headers, `whsec_` secrets, five minutes' tolerance |
| `TwilioSignatureVerifier`, `twilioSignature`, `TWILIO_SIGNATURE_HEADER` | Twilio: HMAC-SHA1 of the URL followed by the form parameters in key order |

```ts
import { HmacSha256HeaderVerifier, inboundWebhookRequest } from "@kit/signature";

const verifier = new HmacSha256HeaderVerifier({ header: "x-hub-signature-256", prefix: "sha256=" }, secret);
const check = verifier.verify(inboundWebhookRequest(rawBody, headers));
if (check.verdict !== "VALID") {
	// refuse: check.reason says why
}
```

## Options

None: each verifier takes its key (and, for Standard Webhooks, a clock) in its constructor. The package never reads
`process.env`.

## Required models

None.

## Tests

`src/__tests__/`: every verdict of every scheme, the request shape and the form parser. 100% on all four coverage
metrics, from this package's tests alone. The API's receiving routes and their end-to-end tests prove the schemes
work together with the inbound webhook receiver.
