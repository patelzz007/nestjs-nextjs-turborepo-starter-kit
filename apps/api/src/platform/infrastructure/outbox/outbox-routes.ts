// ============================================
// platform/infrastructure/outbox/outbox-routes.ts — which outbox rows each relay may claim
// ============================================
// The API runs two relays over one `OutboxEvent` table: platform events go to Kafka, email requests are handed off
// to the email queue (ADR 060). Each claims only its own route, so a broker outage never holds back an email and an
// email row never reaches the broker. `any` is the unfiltered claim (operator tooling, tests).
//
// Design: a closed union the repository maps to SQL (`@kit/outbox` is generic over it — OCP for a third route).

/** One relay's share of the outbox. */
export type ApiOutboxRoute = "any" | "kafka" | "email";
