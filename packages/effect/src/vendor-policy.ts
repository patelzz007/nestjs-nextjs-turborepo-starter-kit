import { Duration, Effect, Schedule } from "effect";

import type { VendorCallOptions } from "./vendor-call-options";
import { isRetryableVendorError, VendorTimeoutError, type VendorCallContext, type VendorCallError } from "./vendor-errors";

/**
 * Wraps one vendor call in its policy: a time limit per attempt, then retries with exponential, jittered back-off for
 * the failures a retry can fix ({@link isRetryableVendorError}). A timeout becomes a {@link VendorTimeoutError}.
 *
 * **How to use:** `withVendorPolicy(sendJson(request, Schema, context), context, options)`.
 * **Where to use:** around every single vendor call in an Effect kit, once (not around a whole workflow, which would
 * retry steps that already succeeded).
 * **Design:** SRP — time limit and retries only; DIP — takes any effect failing with `VendorCallError`, not a
 * concrete client; OCP — policy values come from options, not code.
 *
 * @example
 * const answer = withVendorPolicy(call, { vendor: "resend", operation: "sendEmail" }, options);
 */
export function withVendorPolicy<A, R>(
	call: Effect.Effect<A, VendorCallError, R>,
	context: VendorCallContext,
	options: VendorCallOptions,
): Effect.Effect<A, VendorCallError, R> {
	const attempt = call.pipe(
		Effect.timeout(Duration.millis(options.timeoutMs)),
		Effect.catchTag("TimeoutError", (): Effect.Effect<A, VendorCallError> => Effect.fail(new VendorTimeoutError({ ...context, timeoutMs: options.timeoutMs }))),
	);
	return Effect.retry(attempt, {
		schedule: Schedule.exponential(Duration.millis(options.retry.baseDelayMs)).pipe(Schedule.jittered),
		times: options.retry.attempts,
		while: isRetryableVendorError,
	});
}
