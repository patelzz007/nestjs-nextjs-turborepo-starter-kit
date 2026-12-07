# `@kit/messaging`

Portable **Redis, BullMQ, Kafka, and RabbitMQ (placeholder)** wiring for Node and NestJS: connection supervision, health, Kafka client configuration, TLS / SASL, topic provisioning and the outbox message envelope.

**No domain logic lives here.** Queue names, event schemas, processors and inbox projections belong in your application (this repository's analytics inbox is [`@workspace/analytics-inbox`](../analytics-inbox/README.md)).

| | |
|---|---|
| **Runtime** | Node; NestJS 12 for `./nest` (optional peer) |
| **Licence** | MIT. `"private": true` until the first publish (decision P4) |
| **Forbidden consumers** | Browser bundles and mobile apps |

---

## Install

```json
{
  "dependencies": {
    "@kit/messaging": "workspace:*"
  }
}
```

3. Create app config (only file you edit per project):

```typescript
// apps/api/src/messaging/app-messaging.config.ts
import type { MessagingModuleOptions } from "@kit/messaging/nest";

// Values come from YOUR app's validated config — this package never reads process.env.
export function buildAppMessagingConfig(config: MyAppConfig["messaging"]): MessagingModuleOptions {
  return {
    clientId: config.clientId,
    connectionName: config.connectionName,
    queueNames: ["email.send", "reports.generate"], // your queues
    bullPrefix: "bull",
    healthQueueName: "email.send",
    redisUrl: config.redisUrl, // undefined → Redis + BullMQ disabled
    kafkaBrokers: config.kafkaBrokers, // undefined → Kafka disabled (publish() rejects)
    kafkaSecurity: config.kafkaSecurity, // TLS / SASL — KAFKA_PLAINTEXT_SECURITY for a local broker
    kafkaDeliveryTimeoutMs: config.kafkaDeliveryTimeoutMs, // bound on one publish, retries included
    rabbitmqUrl: config.rabbitmqUrl, // undefined → RabbitMQ placeholder disabled
  };
}
```

4. Register in `AppModule`:

```typescript
import { registerMessagingInfrastructureModule } from "@kit/messaging/nest";
import { buildAppMessagingConfig } from "./messaging/app-messaging.config";

@Module({
  imports: [
    registerMessagingInfrastructureModule(buildAppMessagingConfig(appConfig.messaging)),
  ],
})
export class AppModule {}
```

5. Add processors in **your** feature modules:

```typescript
@Processor("email.send")
@Injectable()
export class EmailSendProcessor extends WorkerHost {
  public async process(job: Job): Promise<void> {
    // your logic
  }
}
```

---

## What you get

| Export | Purpose |
|--------|---------|
| `@kit/messaging` | Redis/Bull helpers, outbox schemas |
| `@kit/messaging/nest` | `MessagingInfrastructureModule`, health indicators, tokens |
| `@kit/messaging/kafka` | Framework-free Kafka building blocks: TLS / SASL env contract (`KafkaSecurityEnvShape`, `listKafkaSecurityEnvIssues`, `toKafkaSecurityOptions`), `buildKafkaClientConfig` (logger + level in one place), `createKafkaLogger`, `AggregatingKafkaLogSink` (retry-storm aggregation with repeat counts), `provisionKafkaTopics` |

### Nest modules (all via `registerMessagingInfrastructureModule`)

- **Redis** — `REDIS_PUBLISHER`, `REDIS_SUBSCRIBER` (ioredis, or `null` if no URL)
- **BullMQ** — registers all `queueNames`, exports `BullModule`
- **Kafka** — `KafkaProducerService.publish(topic, envelope, partitionKey?)` on `@platformatic/kafka` (pure JavaScript, no native build; [ADR 088](../../docs/adr/088-platformatic-kafka-client.md)): idempotent producer, `acks = all`, no topic auto-creation. It resolves only once the broker acknowledged the record and rejects with `KafkaProducerDisabledError` (no brokers), `KafkaProducerNotConnectedError` (still connecting in the background — boot never waits for Kafka, retries use `kafkaConnectBackoff` — or after shutdown) or `KafkaPublishError` (not acknowledged within `kafkaDeliveryTimeoutMs`). Every message carries the envelope's stable `eventId` in the body and in the `event-id` header (`KAFKA_EVENT_ID_HEADER`), plus `event-type` (`KAFKA_EVENT_TYPE_HEADER`). `KafkaHealthIndicator` is unhealthy while the producer is not connected or a metadata request fails (report: `state`, `lastFailure`).
- **RabbitMQ** — placeholder service + health (logs when URL set, no consumers)

---

## Configuration (explicit, no environment reads)

This package **never reads `process.env`**. The app validates its own
environment (apps/api: `REDIS_URL`, `KAFKA_BROKERS`, `RABBITMQ_URL`,
`MESSAGING_CLIENT_ID`, `MESSAGING_CONNECTION_NAME` — see
[API configuration](../../docs/technical/configuration/api.md)) and passes the values
through `MessagingModuleOptions`:

| Option | Purpose |
|--------|---------|
| `redisUrl` | Enables Redis + BullMQ (`undefined` disables) |
| `kafkaBrokers` | Kafka bootstrap servers (`undefined` disables) |
| `kafkaSecurity` | TLS (`caLocation`) / SASL (`plain` needs TLS, `scram-sha-256`, `scram-sha-512`) — build it with `toKafkaSecurityOptions(env)` |
| `kafkaDeliveryTimeoutMs` | The publish budget, retries included (a deadline in `publish`; also caps one request's timeout) |
| `rabbitmqUrl` | Placeholder health only (`undefined` disables) |

---

## Core schemas (framework-agnostic)

```typescript
import { MessageEnvelopeSchema, EmptyQueuePayloadSchema } from "@kit/messaging";
```

Use these for Kafka payloads and payload-less BullMQ scheduler jobs in any app. The
transactional outbox row schemas (`OutboxEventRecordSchema`, `OutboxEventStatusSchema`) live
in `@workspace/shared` next to the Kafka topic catalog.

`MessageEnvelopeSchema` requires `eventId` (uuid): the producer-assigned, stable id of the event — in the transactional outbox pattern it is the outbox row id. A message republished after a crash keeps the same `eventId`, so consumers dedupe on it in an inbox table (`INSERT … ON CONFLICT DO NOTHING` in the same transaction as their side effect). See [ADR 015](../../docs/adr/015-transactional-outbox-and-inbox.md).

---

## Docker (reference)

This repo’s `compose.yml` is app-agnostic except Bull Board’s `QUEUE_NAMES` list — keep that in sync with your app config.

---

## Design rules

1. **Processors never live in this package** — only connection plumbing.
2. **Queue names are configured, not hardcoded** — pass `queueNames: [...]`.
3. **Kafka topics are strings** — app validates with its own Zod enums.
4. **Disabled never fakes success** — an `undefined` connection setting disables that broker without crashing boot, and any attempt to use it (e.g. `publish()`) fails with a typed error instead of pretending it worked.
6. **Topics are provisioned, not auto-created** — use `provisionKafkaTopics` (the repo runs it via `pnpm --filter @workspace/analytics-consumer kafka:provision-topics`). It returns only once every topic it created has a leader on each partition
   (polling within the given timeout; `KafkaTopicNotReadyError` otherwise): `createTopics` is acknowledged
   before leader election finishes, so producing straight after a bare `createTopics` can fail with
   "Unknown topic or partition".
5. **No environment reads** — connection settings arrive through options, validated by the app.

---

## Tests

Unit tests in `__tests__/`, 100% on all four coverage metrics (R11).

---

## See also

- [Architecture ELI5](../../docs/technical/architecture.md)
- [Messaging ops](../../docs/technical/messaging.md)
