import type { VendorCallError, VendorRejectedError } from "@kit/effect";
import { Effect } from "effect";
import type { z } from "zod";

import { SocialTokenRejectedError, type SocialSignInError } from "../social-sign-in-errors";

// Small programs every provider shares (DRY): reading an answer through a schema as a refusal rather than a crash,
// and turning the token endpoint's 4xx into "the code was refused".

/**
 * Reads `value` through `schema`; a mismatch is a {@link SocialTokenRejectedError} with `rejection`.
 *
 * **How to use:** `yield* parsedAs("google", GoogleIdTokenClaimsSchema, claims, "CLAIMS_INVALID")`.
 * **Where to use:** reading verified claims or a profile answer.
 * **Design:** SRP — one way to validate a provider's data (Zod for wire validation, decision G3).
 */
export function parsedAs<TSchema extends z.ZodType>(
	provider: string,
	schema: TSchema,
	value: object,
	rejection: "CLAIMS_INVALID" | "PROFILE_INVALID",
): Effect.Effect<z.output<TSchema>, SocialTokenRejectedError> {
	const parsed = schema.safeParse(value);
	return parsed.success ? Effect.succeed(parsed.data) : Effect.fail(new SocialTokenRejectedError({ provider, rejection, reason: parsed.error.message }));
}

/**
 * The token endpoint's refusal (`invalid_grant`, a wrong verifier, a reused code: any 4xx) as "the code was refused",
 * so the product answers 401 rather than 502; outages and timeouts stay vendor errors.
 *
 * **How to use:** `codeRejectionOf("google", this.json("exchangeCode", request, OAuthTokenResponseSchema))`.
 * **Where to use:** every provider's code exchange.
 * **Design:** SRP — one mapping (DRY).
 */
export function codeRejectionOf<TValue, TServices>(
	provider: string,
	program: Effect.Effect<TValue, VendorCallError, TServices>,
): Effect.Effect<TValue, SocialSignInError, TServices> {
	return program.pipe(
		Effect.catchTag("VendorRejectedError", (error: VendorRejectedError) =>
			Effect.fail(new SocialTokenRejectedError({ provider, rejection: "CODE_REJECTED", reason: `${String(error.status)} ${error.reason}` })),
		),
	);
}
