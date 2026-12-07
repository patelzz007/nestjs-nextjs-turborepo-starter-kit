// ============================================
// nest/idempotent-route.decorator.ts — marks a route as safe to retry with an Idempotency-Key
// ============================================
// Design: Decorator (metadata only) read by `IdempotencyInterceptor`; the product composes it with its own OpenAPI
// text (its timings and error codes), so the kit never states a product's numbers.

import { SetMetadata } from "@nestjs/common";

/** Reflector metadata key written by {@link IdempotentRoute} and read by `IdempotencyInterceptor`. */
export const IDEMPOTENT_OPTIONS_METADATA = "kit:idempotent-options";

/** Per-route idempotency behaviour. */
export interface IdempotentOptions {
	/** When true, a request without an `Idempotency-Key` header is refused (400 IDEMPOTENCY_KEY_REQUIRED). */
	readonly required: boolean;
}

/**
 * Makes a non-idempotent route (typically a `POST` create) safe to retry with an `Idempotency-Key` header.
 *
 * **How to use:** `@IdempotentRoute()` (key optional) or `@IdempotentRoute({ required: true })` on a handler or a
 * controller; compose it with `@ApiHeader(...)` in the product's own decorator to document the header.
 * **Where to use:** state-changing routes a client may retry (creates, payments, uploads).
 * **Design:** Metadata decorator (the interceptor does the work — SRP).
 */
export function IdempotentRoute(options: Partial<IdempotentOptions> = {}): MethodDecorator & ClassDecorator {
	const resolved: IdempotentOptions = { required: options.required ?? false };
	return SetMetadata(IDEMPOTENT_OPTIONS_METADATA, resolved);
}
