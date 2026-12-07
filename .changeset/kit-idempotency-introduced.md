---
"@kit/idempotency": minor
---

Introduce `@kit/idempotency` (ADR 061): the `Idempotency-Key` header and its schema, the canonical request fingerprint and body rule, the scope builder, the lease-and-replay ledger over a record-store port and a per-key lock port, Postgres advisory key locks, and the client-facing errors. `./contracts` holds the header names for browsers and mobile. Moved from the API's `platform/infrastructure/idempotency`; the Prisma record store, the timings, the scope's principal and tenant, the interceptor and the retention job stay in the application.
