import { describe, expect, it } from "@effect/vitest";
import { Effect, Fiber } from "effect";
import { TestClock } from "effect/testing";

import { VendorCallOptionsSchema } from "../vendor-call-options";
import { VendorRejectedError, VendorServerError, VendorTimeoutError, type VendorCallError } from "../vendor-errors";
import { withVendorPolicy } from "../vendor-policy";

const CONTEXT = { vendor: "twilio", operation: "sendMessage" };
const OPTIONS = VendorCallOptionsSchema.parse({ timeoutMs: 1000, retry: { attempts: 2, baseDelayMs: 100 } });
/** Far more than every back-off of the test's options together, so all retries have run. */
const PAST_EVERY_RETRY = "1 minute";

/** A call that fails with the given errors in order, then succeeds; it counts its attempts. */
function flakyCall(failures: readonly VendorCallError[]): { readonly call: Effect.Effect<string, VendorCallError>; readonly attempts: () => number } {
	let attempt = 0;
	const call = Effect.suspend((): Effect.Effect<string, VendorCallError> => {
		const failure = failures.at(attempt);
		attempt += 1;
		return failure === undefined ? Effect.succeed("sent") : Effect.fail(failure);
	});
	return { call, attempts: (): number => attempt };
}

describe("withVendorPolicy", () => {
	it.effect("retries a retryable failure and returns the later success", () =>
		Effect.gen(function* () {
			const flaky = flakyCall([new VendorServerError({ ...CONTEXT, status: 503 }), new VendorServerError({ ...CONTEXT, status: 502 })]);
			const fiber = yield* Effect.forkChild(withVendorPolicy(flaky.call, CONTEXT, OPTIONS));
			yield* TestClock.adjust(PAST_EVERY_RETRY);
			expect(yield* Fiber.join(fiber)).toBe("sent");
			expect(flaky.attempts()).toBe(3);
		}),
	);

	it.effect("never retries a refusal", () =>
		Effect.gen(function* () {
			const refusal = new VendorRejectedError({ ...CONTEXT, status: 400, reason: "bad number" });
			const flaky = flakyCall([refusal]);
			const error = yield* Effect.flip(withVendorPolicy(flaky.call, CONTEXT, OPTIONS));
			expect(error).toEqual(refusal);
			expect(flaky.attempts()).toBe(1);
		}),
	);

	it.effect("stops after the configured retries and fails with the last error", () =>
		Effect.gen(function* () {
			const last = new VendorServerError({ ...CONTEXT, status: 504 });
			const flaky = flakyCall([new VendorServerError({ ...CONTEXT, status: 500 }), new VendorServerError({ ...CONTEXT, status: 503 }), last]);
			const fiber = yield* Effect.forkChild(Effect.flip(withVendorPolicy(flaky.call, CONTEXT, OPTIONS)));
			yield* TestClock.adjust(PAST_EVERY_RETRY);
			expect(yield* Fiber.join(fiber)).toEqual(last);
			expect(flaky.attempts()).toBe(3);
		}),
	);

	it.effect("turns a call that outlives its time limit into a timeout error (after its retries)", () =>
		Effect.gen(function* () {
			const fiber = yield* Effect.forkChild(Effect.flip(withVendorPolicy(Effect.never, CONTEXT, OPTIONS)));
			yield* TestClock.adjust(PAST_EVERY_RETRY);
			expect(yield* Fiber.join(fiber)).toEqual(new VendorTimeoutError({ ...CONTEXT, timeoutMs: 1000 }));
		}),
	);
});
