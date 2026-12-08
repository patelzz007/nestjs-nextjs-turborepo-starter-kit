---
title: "ADR: RabbitMQ Placeholder"
description: Architecture decision record for keeping RabbitMQ in Docker Compose as a placeholder until a non-Node worker needs AMQP.
order: 129
author: Backend Team
category: Architecture decisions
date: 1788480000000
lastUpdated: 1788566400000
editedAt: 1795627980000
coverImage: /images/covers/adr/rabbitmq-placeholder.webp
tags:
  - adr
  - rabbitmq
  - messaging
  - infrastructure
---

## ADR metadata

| Field | Value |
| --- | --- |
| Lifecycle | Superseded |
| Implementation | Not applicable |
| Validity | Historical |
| Supersedes | — |
| Superseded by | [ADR 103](103-rabbitmq-removed.md) |
| Amends | — |
| Amended by | — |
| Last verified | 2026-12-08 |

## Status

**Superseded by [ADR 103](103-rabbitmq-removed.md) (2026-12-08):** the placeholder was removed (container, client
module, configuration, health check, operations probe). Kept for history.

Was: Accepted — infrastructure only. The NestJS API did **not** connect to RabbitMQ.

## Context

`compose.yml` runs RabbitMQ for local development. BullMQ (Redis) handles internal job execution; Kafka handles durable platform events via the transactional outbox.

We anticipate future **non-Node workers** (Python, Go, or other runtimes) that may prefer AMQP over Redis streams or Kafka consumers.

## Decision

- Keep RabbitMQ in Docker Compose as a **placeholder**.
- Do **not** wire RabbitMQ in `apps/api` until a concrete worker exists.
- Document connection defaults in `apps/api/.env.example` (commented).

## Consequences

- Developers see four infra services in compose but only Redis + Kafka are API-integrated today.
- When a non-Node worker is added, create a dedicated app under `apps/` and an ADR update describing the queue/exchange contract.

## Revisit when

- A service outside NestJS needs durable task delivery with AMQP routing semantics.
- BullMQ or Kafka cannot meet latency, routing, or operator requirements for that workload.
