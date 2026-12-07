---
"@kit/audit": minor
---

Introduce `@kit/audit`: what an audit record or a log line may keep. One list of secret field names redacted everywhere (`redactSecrets`, `redactUrl`, `buildPinoRedactPaths`), the personal-data mask policy both audit trails share (`isPersonalDataField`, `PII_MASK`, `AUDIT_PAYLOAD_MAX_BYTES`; the data-change capture trigger is generated from it), and `auditErrorDetail`, the bounded, redacted description of why something failed (the reader of a non-Error's message is injectable). `./contracts` holds the request-facts contract (shared re-exports it). Moved from the API's logging and audit infrastructure; the audit tables, the request-entry builder, the trail service and the transaction log stay in the application.
