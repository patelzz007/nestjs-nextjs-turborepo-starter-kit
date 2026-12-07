import { DomainError } from "@kit/core";
import { toVendorCallFailure, type VendorCallError, type VendorCallFailure } from "@kit/effect";
import { Data } from "effect";

/** Why a provider's answer was refused even though the call itself succeeded. */
export type SocialTokenRejection =
	| "CODE_REJECTED"
	| "ID_TOKEN_INVALID"
	| "NONCE_MISMATCH"
	| "ISSUER_MISMATCH"
	| "CLAIMS_INVALID"
	| "HOSTED_DOMAIN_MISMATCH"
	| "PROFILE_INVALID"
	| "CLIENT_SECRET_UNSIGNABLE";

/**
 * The provider answered, but what it answered does not prove a sign-in: a refused code, an ID token whose signature,
 * issuer, audience, lifetime or nonce does not check out, or claims that are not what the provider documents.
 *
 * **How to use:** `Effect.fail(new SocialTokenRejectedError({ provider: "google", rejection: "NONCE_MISMATCH", reason }))`.
 * **Where to use:** inside the kit's provider programs; a façade caller sees it as {@link SocialSignInRejected}.
 * **Design:** Data.TaggedError — a typed Effect failure beside the vendor call errors (decision E1); SRP — one kind.
 */
export class SocialTokenRejectedError extends Data.TaggedError("SocialTokenRejectedError")<{
	readonly provider: string;
	readonly rejection: SocialTokenRejection;
	readonly reason: string;
}> {}

/** What a provider program can fail with: the call failed, or its answer proves nothing. */
export type SocialSignInError = VendorCallError | SocialTokenRejectedError;

/**
 * The Promise face of {@link SocialTokenRejectedError}: a `DomainError` a product maps to its own 401.
 *
 * **How to use:** `catch (error) { if (error instanceof SocialSignInRejected) throw new SignInRefusedError(); }`.
 * **Where to use:** the product's social sign-in command.
 * **Design:** Inheritance — a `DomainError` with the provider and the rejection as details; SRP — one failure.
 */
export class SocialSignInRejected extends DomainError {
	public readonly code = "SOCIAL_SIGN_IN_REJECTED";

	/**
	 * Keeps the rejection.
	 *
	 * **How to use:** built by {@link socialSignInFailureOf}.
	 * **Where to use:** never by a product.
	 * **Design:** SRP — one failure with its details.
	 */
	public constructor(
		public readonly rejection: SocialTokenRejection,
		provider: string,
		reason: string,
	) {
		super(`${provider} sign-in was refused: ${reason}`, { provider, rejection });
	}
}

/**
 * The Promise-world error for a failed provider program: a {@link SocialSignInRejected} for a refused answer, the
 * `@kit/effect` `VendorCallFailure` for a failed call.
 *
 * **How to use:** `runtime.run(program, socialSignInFailureOf)`.
 * **Where to use:** the kit's façade.
 * **Design:** SRP — one mapping for every program (DRY).
 */
export function socialSignInFailureOf(error: SocialSignInError): SocialSignInRejected | VendorCallFailure {
	return error._tag === "SocialTokenRejectedError" ? new SocialSignInRejected(error.rejection, error.provider, error.reason) : toVendorCallFailure(error);
}
