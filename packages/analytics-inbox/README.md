# `@workspace/analytics-inbox`

The analytics warehouse's Kafka consumer inbox: an idempotent claim and its side effect in one transaction, dead-lettering, retention of the claim and dead-letter ledgers, and the feature-flag exposure, metric and experiment-result projections.

It is this product's, not a kit package: the event shapes (`PlatformEventMessage`), the flag and experiment projections and the warehouse tables are product rules. The transport underneath (Kafka, Redis, BullMQ) is [`@kit/messaging`](../messaging/README.md).

| | |
|---|---|
| **Runtime** | Node (`pg`, `node:crypto`) |
| **Used by** | `apps/analytics-consumer` (runs it) and the API seed (replays published outbox events through it, so the rows the seed writes are exactly the rows the consumer writes) |

## Tests

Unit tests in `src/__tests__/`, 100% on all four coverage metrics. The SQL is proven against a real database by `apps/analytics-consumer`'s e2e suite.
