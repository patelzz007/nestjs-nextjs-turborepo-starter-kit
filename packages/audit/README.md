# `@kit/audit`

This package decides what an audit record or a log line may keep. Secrets are never written anywhere. Personal data copied into an audit record is masked. The reason a request failed is recorded bounded, with credentials and addresses hidden. The audit tables, the request-entry builder, the trail service and the transaction log stay in the product.

| | |
|---|---|
| **Runtime** | Node (`./contracts`: anywhere) |
| **Licence** | MIT. `"private": true` until the first publish (decision P4) |
| **Forbidden consumers** | Browser and mobile bundles may import `./contracts` only (listed in `SERVER_ONLY_KIT_PACKAGES`) |

## Public exports

| Area | Exports | Rule |
|---|---|---|
| Secret redaction | `SENSITIVE_FIELD_NAMES`, `isSensitiveFieldName`, `redactSecrets`, `redactUrl`, `buildPinoRedactPaths`, `REDACTED`, `CIRCULAR` | one list for every sink: structured log data, URL query strings, pino paths. Matched case-insensitively, ignoring separators; the tenant id is never redacted |
| Personal data | `PII_FIELD_NAMES`, `EMAIL_FIELD_NAMES`, `isPersonalDataField`, `isEmailField`, `normalizeAuditFieldName`, `PII_MASK`, `AUDIT_PAYLOAD_MAX_BYTES` | the one policy both audit trails apply (the HTTP trail in TypeScript, the data-change trail inside PostgreSQL, generated from these constants) |
| Why it failed | `auditErrorDetail`, `redactErrorText`, `NON_ERROR_THROWN` | class, message, code, `cause` chain and (for a server fault) the first application frames, each bounded; URL credentials redacted and e-mail addresses masked |
| Contract (`./contracts`) | `AuditRequestHeadersSchema`, `AuditErrorDetailSchema`, `AuditErrorLinkSchema` and their bounds | what a stored audit row's request facts look like |

## Binding it

```ts
// pino: never log a secret
Fastify({ logger: { redact: { paths: buildPinoRedactPaths(), censor: REDACTED } } });

// an audit row's failure detail; read provider rejection objects your own way
auditErrorDetail(caught, { withStack: status >= 500, workingDirectory: process.cwd(), readMessage: readProviderMessage });
```

## Options

`auditErrorDetail` takes `withStack`, `workingDirectory` and an optional `readMessage`. The package never reads `process.env`.

## Required models

None. A product stores the entries in its own audit tables.

## Tests

Unit tests in `__tests__/`, 100% on all four coverage metrics (R11).
