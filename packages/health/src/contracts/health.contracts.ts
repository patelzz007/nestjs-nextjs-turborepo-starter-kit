// ============================================
// contracts/health.contracts.ts - the response contracts of the health probes
// ============================================
// The bodies `GET /health/live`, `/health/ping`, `/health/ready`, `/health` and `/health/deep` answer. Zod only, so a
// browser or mobile bundle can import them (`@kit/health/contracts`) to read a probe. Like every response schema they
// strip unknown keys instead of rejecting them.
//
// Design: Value Objects (immutable schemas); ISP — the contracts entry carries no Node or NestJS code, so a client
// that only reads a probe depends on nothing else.

import { EpochMsSchema } from "@kit/core/contracts";
import { z } from "zod";

/** Legacy `GET /health` payload (deprecated alias — prefer `/health/live` and `/health/ready`). */
export const HealthResponseSchema = z.object({
	status: z.string(),
	db: z.string(),
	timestamp: EpochMsSchema,
});

/** The legacy `GET /health` body. */
export type HealthResponse = z.output<typeof HealthResponseSchema>;

/** Outcome of one readiness probe. */
export const HealthProbeStatusSchema = z.enum(["up", "down"]);

/** `up` or `down`. */
export type HealthProbeStatus = z.output<typeof HealthProbeStatusSchema>;

/** `GET /health/live` — the process is running and the event loop answers. */
export const LivenessResponseSchema = z.object({
	status: z.literal("ok"),
	uptimeSeconds: z.number().nonnegative().meta({ description: "Seconds since the Node.js process started", example: 3600 }),
	timestamp: EpochMsSchema,
});

/** The `GET /health/live` body. */
export type LivenessResponse = z.output<typeof LivenessResponseSchema>;

/**
 * `GET /health/ping` — the connection-quality probe the apps time. As small as an answer can be: the apps measure how
 * long it takes to arrive, not what it says.
 */
export const PingResponseSchema = z.object({
	timestamp: EpochMsSchema,
});

/** The `GET /health/ping` body. */
export type PingResponse = z.output<typeof PingResponseSchema>;

/** One scalar of a module health report (JSON-safe: a `bigint` counter is sent as a number). */
export const ModuleHealthDetailValueSchema = z.union([z.string(), z.number(), z.boolean(), z.null()]);

/** One JSON-safe report scalar. */
export type ModuleHealthDetailValue = z.output<typeof ModuleHealthDetailValueSchema>;

/** One dependency checked by `GET /health/ready`. */
export const ReadinessCheckSchema = z.object({
	name: z.string().meta({ description: "Probe name (startup, database, or a module indicator)", example: "database" }),
	status: HealthProbeStatusSchema,
	critical: z.boolean().meta({ description: "Whether a failing probe makes the API not-ready (HTTP 503)" }),
	details: z
		.record(z.string(), ModuleHealthDetailValueSchema)
		.optional()
		.meta({
			description: "Module indicator report (same as `/health/deep`), e.g. Kafka `state` / `lastFailure`",
			example: { state: "connecting", lastFailure: "producer connecting: Local: Broker transport failure" },
		}),
});

/** One readiness check. */
export type ReadinessCheck = z.output<typeof ReadinessCheckSchema>;

/** `GET /health/ready` body when the API can serve traffic (HTTP 200). */
export const ReadinessResponseSchema = z.object({
	status: z.literal("ready"),
	checks: z.array(ReadinessCheckSchema),
	timestamp: EpochMsSchema,
});

/** The `GET /health/ready` body. */
export type ReadinessResponse = z.output<typeof ReadinessResponseSchema>;

/** One module indicator in `GET /health/deep`. */
export const ModuleHealthSchema = z.object({
	name: z.string(),
	healthy: z.boolean(),
	details: z.record(z.string(), ModuleHealthDetailValueSchema),
});

/** One module's deep-health entry. */
export type ModuleHealth = z.output<typeof ModuleHealthSchema>;

/** `GET /health/deep` payload — the legacy health shape plus filesystem, external checks and per-module reports. */
export const DeepHealthResponseSchema = HealthResponseSchema.extend({
	filesystem: z.string(),
	checks: z.record(z.string(), z.string()),
	modules: z.array(ModuleHealthSchema),
});

/** The `GET /health/deep` body. */
export type DeepHealthResponse = z.output<typeof DeepHealthResponseSchema>;
