// ============================================
// @kit/core/node — the kernel's Node-only pieces
// ============================================
// Graceful shutdown, the per-request correlation id and the background-work correlation scope. They use Node APIs
// (`process` signals, `AsyncLocalStorage`), so they live outside the root entry, which stays browser-safe (the
// browser vocabulary imports it). Framework-free: NestJS, Fastify or plain Node services wire them in.
//
// Design: ISP — Node-only code behind its own entry, so browser bundles never pull it in.

export {
	CORRELATION_ID_HEADER,
	correlationIdFor,
	CorrelationIdSchema,
	generateCorrelationId,
	MAX_CORRELATION_ID_LENGTH,
	readIncomingCorrelationId,
	type CorrelationHeaders,
} from "./correlation-id";
export {
	registerGracefulShutdown,
	runGracefulShutdown,
	SHUTDOWN_EXIT_FAILURE,
	SHUTDOWN_EXIT_OK,
	SHUTDOWN_SIGNALS,
	type ClosableApplication,
	type GracefulShutdownDependencies,
	type ShutdownLog,
	type ShutdownProcess,
	type ShutdownReadinessProbe,
} from "./graceful-shutdown";
export { AsyncLocalCorrelationScope, currentWorkCorrelationId, type RequestCorrelationSource } from "./work-correlation";
