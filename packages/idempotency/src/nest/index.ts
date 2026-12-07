// @kit/idempotency/nest — the NestJS side: the `@IdempotentRoute()` marker and the global interceptor that runs the
// Idempotency-Key protocol over the ledger and the product's ports.
export {
	IDEMPOTENCY_HTTP_PORTS,
	IDEMPOTENCY_LEDGER,
	IdempotencyInterceptor,
	type IdempotencyHttpPorts,
	type IdempotencyLedgerPort,
	type IdempotentHttpReply,
	type IdempotentHttpRequest,
} from "./idempotency.interceptor";
export { IDEMPOTENT_OPTIONS_METADATA, IdempotentRoute, type IdempotentOptions } from "./idempotent-route.decorator";
