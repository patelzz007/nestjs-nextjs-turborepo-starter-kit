// ============================================
// platform/infrastructure/idempotency/idempotency-http.ports.ts — the API's answers to `@kit/idempotency/nest`
// ============================================
// The kit's `IdempotencyInterceptor` runs the Idempotency-Key protocol (docs/technical/api/routes.md → "Idempotency",
// ADR 061); these are the parts only the API knows: the key's scope (the server-verified principal and tenant from the
// request context — never raw headers), the correlation ids, and the wire form of a handler's result (exactly what the
// `preSerialization` hook sends: bigint → number).
//
// Design: Adapter (the request context and the serialiser, shaped as the kit's `IdempotencyHttpPorts` — DIP).

import type { CorrelationHeaders } from "@kit/core/node";
import type { IdempotencyHttpPorts, IdempotentHttpRequest } from "@kit/idempotency/nest";
import { JsonValueSchema, type DataValue, type JsonValue } from "@workspace/shared";
import { z } from "zod";

import type { RequestContextService } from "../context/request-context";
import { parsePreSerializationValue, serializePreSerializationValue, type PreSerializationPayload } from "../utils/serialize-pre-serialization-value";
import { buildRequestIdempotencyScope } from "./idempotency-request";

/** A header bag, as `correlationIdFor` reads one (Node's `IncomingMessage`, or Fastify's injected request in tests). */
const HeaderBagSchema = z.object({ headers: z.record(z.string(), z.union([z.string(), z.array(z.string()), z.undefined()])) });

/**
 * A Fastify request carries the raw request it wraps. `z.custom` with a real check validates it WITHOUT cloning, so
 * the raw object keeps its identity — `correlationIdFor` memoises the id per raw request in a `WeakMap`, and a copy
 * would mint a second id for the same request.
 */
const FastifyRawRequestSchema = z.object({
	raw: z.custom<CorrelationHeaders>((value): boolean => HeaderBagSchema.safeParse(value).success),
});

/**
 * The wire form of a handler's result (bigint → number, as the `preSerialization` hook sends it); `null` when it has
 * none — a programming error on an idempotent route, which the kit reports.
 *
 * **How to use:** `toStorableBody(result)`.
 * **Where to use:** the kit's interceptor, through the ports below.
 * **Design:** Mapper over the API's serialiser.
 */
export function toStorableIdempotentBody(result: DataValue): JsonValue | null {
	const payload: PreSerializationPayload = result;
	const preSerialized = parsePreSerializationValue(payload);
	const json = preSerialized === null ? undefined : JsonValueSchema.safeParse(serializePreSerializationValue(preSerialized));
	return json?.success === true ? json.data : null;
}

/**
 * The API's {@link IdempotencyHttpPorts} over its request context.
 *
 * **How to use:** `{ provide: IDEMPOTENCY_HTTP_PORTS, useFactory: apiIdempotencyHttpPorts, inject: [RequestContextService] }`.
 * **Where to use:** the idempotency module.
 * **Design:** Adapter (DIP).
 */
export function apiIdempotencyHttpPorts(requestContext: RequestContextService): IdempotencyHttpPorts {
	return {
		scopeOf: (request: IdempotentHttpRequest, routeTemplate: string): string => buildRequestIdempotencyScope(requestContext.current(), request.method, routeTemplate),
		correlationId: (): string | undefined => requestContext.correlationId(),
		replayCorrelationId: (request: IdempotentHttpRequest): string => requestContext.resolveCorrelationId(FastifyRawRequestSchema.parse(request).raw),
		toStorableBody: toStorableIdempotentBody,
	};
}
