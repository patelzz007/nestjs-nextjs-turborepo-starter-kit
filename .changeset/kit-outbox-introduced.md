---
"@kit/outbox": minor
"@kit/messaging": minor
"@kit/core": minor
---

Introduce `@kit/outbox`: the transactional outbox's relays.

- `OutboxDispatcher` (moved out of `@kit/messaging`, which keeps the broker envelope): now generic over the claim route (`OutboxDispatchStore<TRoute>`), so a kit no longer names a product's routes.
- `OutboxHandOffRelay`: at-least-once hand-off to an in-process target, with a sweep and an after-commit `relayOne`.
- `OutboxRowSettler`: the retry / dead-letter policy both relays share. `OutboxRetention`: bounded purge of settled rows.
- `@kit/core`: `purgeInBatches` moved here from `@workspace/shared` (shared re-exports it).
