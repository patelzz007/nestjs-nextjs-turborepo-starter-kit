---
title: "ADR 103: RabbitMQ Removed"
description: The RabbitMQ placeholder (container, client module, configuration, health check and operations probe) is removed. Kafka, the outbox and BullMQ cover the starter's messaging. A product that needs AMQP adds it with its own ADR. Supersedes the RabbitMQ placeholder ADR.
order: 233
author: Platform Team
category: Architecture decisions
date: 1796688000000
lastUpdated: 1796688000000
editedAt: 1796688000000
coverImage: /images/covers/adr/103-rabbitmq-removed.webp
tags:
  - adr
  - messaging
  - infrastructure
  - simplification
---

## ADR metadata

| Field | Value |
| --- | --- |
| Lifecycle | Accepted |
| Implementation | Implemented |
| Validity | Current |
| Supersedes | [RabbitMQ placeholder](rabbitmq-placeholder.md) |
| Superseded by | — |
| Amends | — |
| Amended by | — |
| Last verified | 2026-12-08 |

## Status

Accepted and built (2026-12-08, simplification step 2). Supersedes
[ADR: RabbitMQ Placeholder](rabbitmq-placeholder.md), which is kept for history.

## Context

The placeholder ADR kept RabbitMQ in Docker Compose for a future non-Node worker. Nothing ever published to it or
consumed from it: the API's `RabbitMqService` only reported whether it was enabled. It still started with `pnpm dev`,
appeared in the health checks and had an operations-console probe (finding F5 in
[AUDIT.md](../architecture-simplification/AUDIT.md)).

## Decision

1. Removed: the `rabbitmq` service and volume in `compose.yml`, the RabbitMQ module in `@kit/messaging`,
   `RABBITMQ_URL` from the API configuration, the `rabbitmq` health indicator, the operations-console probe, and the
   `RABBITMQ` value of the operations dependency enum (shared schema and Prisma).
2. The starter's messaging is Kafka for durable events (through the outbox, ADR 015 and ADR 024), BullMQ on Redis for
   jobs, and in-process events inside the API.
3. A product that needs work routing over AMQP adds a broker with its own ADR, its own producers and consumers, and
   its own health check.

## Consequences

- One fewer container and one fewer health dependency in development and CI.
- Rules and docs that list RabbitMQ as an available transport are corrected to the three above.
