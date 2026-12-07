---
"@kit/messaging": minor
---

Introduce `@kit/messaging` (formerly the private `@workspace/messaging`): Redis, BullMQ, Kafka and RabbitMQ wiring for Node and NestJS, with connection supervision, health indicators, Kafka client configuration, TLS / SASL, topic provisioning and the outbox message envelope. Private members follow the kit's underscore convention; NestJS is an optional peer. The analytics warehouse's inbox moved to the application's own `@workspace/analytics-inbox`.
