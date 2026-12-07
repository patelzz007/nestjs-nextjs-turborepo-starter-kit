# `@kit/outbox`

The transactional outbox's relays (ADR 015 pattern). A product writes an event row in the same transaction as the change it describes; a relay later claims due rows and delivers them **at least once, in order**, with per-row exponential backoff, dead-lettering, and a stale-backlog warning. Two relays share one retry policy: `OutboxDispatcher` publishes to a broker; `OutboxHandOffRelay` hands requests to an in-process target (an email queue, a webhook sender) and also takes an after-commit nudge for one row. `OutboxRetention` keeps the table bounded. The table, its SQL, the topics, the wire messages and which rows each relay may claim (its *route*) stay in the product, behind ports.

| | |
|---|---|
| **Runtime** | Node |
| **Licence** | MIT. `"private": true` until the first publish (decision P4) |
| **Forbidden consumers** | Browser and mobile bundles (listed in `SERVER_ONLY_KIT_PACKAGES`) |

## Public exports

| Entry | What it gives |
|---|---|
| `@kit/outbox` | `OutboxDispatcher`, `OutboxPublisherUnavailableError`, `OutboxHandOffRelay`, `OutboxRowSettler`, `computeOutboxRetryDelayMs`, `OutboxRetention`; the ports `OutboxDispatchStore<TRoute>`, `OutboxHandOffStore<TRoute>`, `OutboxPublisher`, `OutboxHandOffTarget`, `OutboxRetentionStore`, `OutboxClock`, `OutboxLogSink` |

## Binding it

```ts
const kafka = new OutboxDispatcher({ store, route: "kafka", publisher, clock, logger, prepare: toWireMessage, policy, limits, random: Math.random });
await kafka.dispatchDue(); // every few seconds

const email = new OutboxHandOffRelay({ store, route: "email", name: "email", currentTarget: () => registry.current(), prepare: toEmailRequest, clock, logger, policy, limits, random: Math.random });
await email.relayDue();          // the sweep (crash backstop)
await email.relayOne(outboxRowId); // right after the enqueueing transaction commits

await new OutboxRetention({ store: retentionRepository, policy: { publishedRetentionMs, deadLetterRetentionMs, purge: { batchSize: 500, timeBudgetMs: 60_000 } }, logger, now: Date.now }).purgeSettled();
```

| What fails | What the relay does |
|---|---|
| The row can never be delivered (`prepare` → malformed) | dead-letters it at once |
| Delivery throws | spends an attempt, backs off (`base × 2^(n-1)`, capped, ± jitter), releases the rest of the batch; dead-letters at `maxAttempts` |
| The publisher throws `OutboxPublisherUnavailableError` (nothing sent) | releases the batch for `baseDelayMs` **without** spending an attempt — an outage of any length never dead-letters an event |

Consumers must dedupe on the event id (the row id): a crash between delivery and the mark delivers it again.

## Options

All passed in by the caller: the store, route, publisher or target, clock, logger, retry policy, limits and jitter source. The package never reads `process.env`.

## Required models

One table the product owns, with an id, topic, partition key, payload, status (`PENDING` / `PUBLISHED` / `FAILED`), attempts, last error, `availableAt` (the lease and backoff), `createdAt` and `publishedAt`. The starter's is `OutboxEvent`.

## Tests

Unit tests in `__tests__/`, 100% on all four coverage metrics (R11). The claim SQL (`FOR UPDATE SKIP LOCKED`) is tested against Postgres in the product's end-to-end suite.
